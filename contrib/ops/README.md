> **This directory is pfw's own tooling for fleets.** `pfw new` copies
> `inventory/`, `policies/` and `.github/` from it into a new fleet, and
> nothing else: the playbooks, the role and the module here are run from
> where pfw is installed, by `pfw fleet plan` and `pfw fleet deploy`, at
> the version a fleet names as `pfw_version`. What follows was written
> when a fleet held a copy of all of it, and says `ansible-playbook` and
> `make` where a fleet now says `pfw fleet`.
>
> A workflow fetches that release of pfw. The repository variable
> `PFW_PACKAGE`, the URL of a `pfw.tar.gz` that `make pkg` built, runs
> that build in its place: one not released yet. An asset of a release of
> the fleet's own repository is fetched with the job's token, at its API
> URL (`https://api.github.com/repos/OWNER/REPO/releases/assets/ID`).

# ops: a fleet of pfw firewalls, run from a GitHub repository

A candidate. This is the repository `pfw new DIR` makes: it holds the
machines, what each group of them runs, and the policies, and a merge to
the default branch (`main` or `master`) deploys it to every machine over SSH, with Ansible.

`pfw menuconfig` does all of what follows from menus. By hand:

```sh
pfw new fleet && cd fleet
pfw hosts add edge-1 deploy@203.0.113.10 --canary
pfw hosts add edge-2 deploy@203.0.113.11
pfw hosts import tailscale --tag edge --user deploy      # or: every machine the tailnet has
pfw hosts import aws --tag role=edge --user admin        # or: the running EC2 instances
pfw hosts tag prod edge-1 edge-2                         # marks of your own: deploy --limit prod
```

```
inventory/NAME.yml               a machine: its group and where SSH finds it
inventory/group_vars/GROUP.yml   what a group runs
policies/                        the policies
known_hosts                      each machine's SSH host key
playbooks/                       deploy, status, rollback
roles/pfw/                       what a deploy does on one machine
library/pfw_state.py             the Ansible module that makes a firewall match
.github/workflows/               check on a pull request, deploy on merge, ops by hand
AGENTS.md                        how an agent adds a rule
```

## What a group runs

```yaml
# inventory/group_vars/servers.yml
pfw_interfaces: [eth0]
pfw_shadow: true                  # shadow mode: counted, nothing blocked. false enforces
pfw_default: http/scrapers.pfc    # a path under policies/, or REMOTE:PATH
pfw_first:
  - net/blocklist.pfc
pfw_routes:
  - policy: rules:baseline/pass.pfc
    port: 8443                    # or udp/53; also dst: and iface:
pfw_knobs:
  http/scrapers.pfc:
    port: 80
pfw_health_urls:                  # optional: a site of yours that should keep answering
  - "http://{{ ansible_host }}/"
```

That is the whole state. A route, a first policy or a knob that is in place
on a machine and not in the file is removed by the next deploy.

## Policies from other repositories

A policy does not have to live in `policies/`. Name the repository it comes
from in `inventory/group_vars/all.yml`, pinned to a commit or a tag:

```yaml
pfw_remotes:
  rules:
    url: https://github.com/yeet-src/pfw-rules.git
    ref: b298cad
```

and use its policies as `REMOTE:PATH` anywhere a policy goes, knobs
included:

```yaml
pfw_routes:
  - policy: rules:http/crawlers.pfc
    port: 8080
pfw_knobs:
  rules:http/crawlers.pfc:
    port: 8080
```

`pfw pull && pfw ls`, on any machine with pfw, lists what a remote has.
Every machine runs the pinned revision. To take a newer one, change `ref`
in a pull request: the deploy applies again only the policies whose own
file changed between the two. Each machine fetches these repositories
itself, so it has to reach their URLs, with whatever access a private one
needs.

## What a deploy does

On the canaries, then on every other machine a quarter at a time:

1. Sends the commit to the machine as a git bundle and has pfw pull it, as
   the remote `ops`. A machine needs no access to GitHub.
2. Compares what the firewall is doing with the group's file, and runs the
   `pfw` commands that close the gap. A policy is applied again only when
   its own file changed.
3. A change to a firewall that enforces is made **on trial**
   (`pfw_trial`, ten minutes).
4. Opens a new SSH connection, asks `pfw_health_urls` from where the deploy
   runs, and runs `pfw_health_commands` on the machine. Each URL was asked
   before the change too: one that did not answer then says nothing of the
   change, and the deploy says so and goes on without it. A change in
   shadow mode asks none.
5. Runs `pfw confirm`, and looks once more that the firewall is as deployed.

A check that fails rolls the trial back and stops the deploy before the
next machine. A machine that cannot be reached is not confirmed either, and
its firewall undoes the change by itself when the trial runs out.

## Machines on AWS

AWS's network driver refuses pfw with the MTU and the queues AWS sets. A
group's file lets the deploy change them, now and at every boot:

```yaml
pfw_interfaces: [ens5]
pfw_fit_interfaces: true       # MTU 3498 or less, and half the queues
```

A plan says what it would change. Where the interface already fits, or has
another driver, nothing is changed. It is off unless it is said: a lower MTU
makes large transfers inside AWS less efficient, fewer queues means fewer
cores receive packets, and the network can drop for a moment as they are set.
`pfw fit --undo IFACE`, on the machine, goes back at its next boot.

## The census

A group's machines can count which attacks arrive that no policy in place
stops. `pfw menuconfig` sets it for a group, or the group's file does:

```yaml
pfw_census: true               # count what every pulled policy would stop
```

The deploy then runs `policies/census/tap.pfc` before everything else: it
copies the first packets of each connection to the service and stops
nothing. The copies are counted on the machine, for the control page's
Census tab, and sent nowhere. `docs/census.md` in pfw says the rest. The
deploy puts back whatever the control page switched that the group's file
does not also say.

## One control page for every firewall

```yaml
# inventory/group_vars/all.yml
pfw_control_page: edge-1
```

`edge-1`'s pfw then serves the control page on a port of its own, 7777
(`pfw_control_page_port`), on loopback (`pfw_control_page_listen`): open it
through SSH, `ssh -L 7777:127.0.0.1:7777 edge-1`, at http://127.0.0.1:7777/. The page shows every machine of `inventory/`,
together and one at a time, and what is done there to all of them is done
on each.

A deploy sets it up. On `edge-1` it opens that listener and mounts on it
the page and a route `/fw/NAME/ctl` for each machine, forwarded to `ws://HOST:9477/ctl` where
HOST is what `inventory/` has for it. On every other machine it opens a
second listener that carries the control route and nothing else, on the
address that name resolves to there (`pfw_control_listen` says another).

The page's "Apply a policy" offers every policy `edge-1` has pulled from
git, from this repository and from `pfw_remotes`, each at its pinned
commit: a deploy writes them beside the page. A policy applied from the
page and not in the group's file is taken away again by the next deploy.

**That listener has no login.** Whoever reaches it controls the firewall:
let `edge-1` reach port 9477 of the others and nothing else, with the
network's own rules, such as a Tailscale ACL. Taking `pfw_control_page`
away takes the routes away; the listener stays bound and answers nothing
until the service is next applied. `pfw up` and an upgrade forget all of
it, and the next deploy puts it back. It needs a pfw that has the page.

### Immutable mode

```yaml
# inventory/group_vars/all.yml
pfw_control_immutable: true
```

The page is then given, on every machine, a route that answers what reads
and refuses what changes: applying and clearing a policy, shadow mode, the
knobs, the interfaces and the census. It shows **Immutable** in
its corner and offers none of them. A firewall is changed by a commit to
this repository and the deploy of it, so every change has an author, a
review and a deploy run to its name, and nobody who can only reach the
page can change anything. `pfw menuconfig` has it in its first menu.

The page still shows the addresses the policies stopped: who may open it
is for the network to say. `pfw` on a machine, for someone with SSH there,
is not touched by this: that is how the deploy itself works.

## Watching it

`make mon` runs Prometheus and
Grafana on this machine, with pfw's dashboard and alert rules, scraping
every machine of `inventory/` over SSH. Nothing is installed on a machine
and nothing is kept when it stops: [`mon/README.md`](mon/README.md).

## Setting it up

1. **Each machine** has a user the deploy logs in as, with the `sudo` pfw
   uses to save its state. pfw itself the first deploy installs, and logs
   in to yeet, when it is given `YEET_API_KEY`; or it is there already,
   installed and logged in by hand.
2. **`pfw hosts add NAME [USER@]ADDRESS`** adds each machine and puts its
   SSH host key in `known_hosts`. Check each key is the one you expect.
3. **An SSH key** the machines accept goes in the repository's secrets as
   `PFW_DEPLOY_KEY`.
4. **The runner has to reach the machines' SSH port.** A runner of
   GitHub's is on the internet, and most machines do not take SSH from
   there. Three ways:
   - **It joins your tailnet for the job.** In Tailscale's console, under
     Trust credentials, make an OpenID Connect credential whose issuer is
     GitHub and whose subject is this repository (`repo:OWNER/REPO:*`), with
     the scope to write auth keys and a tag. An organization can have GitHub
     put IDs in that name (`repo:OWNER@ID/REPO@ID:*`):
     `gh api repos/OWNER/REPO/actions/oidc/customization/sub` gives the
     repository's as `sub_claim_prefix`, and `pfw webconfig` asks it.
     Give the repository what it shows, as the variables `TS_CLIENT_ID` and
     `TS_AUDIENCE`: neither is a secret. The workflows then join as a
     tagged device (`tag:ci`, or the variable `TS_TAGS`) that is gone when
     the job ends. Let that tag reach the machines' SSH port in the
     tailnet's access rules, and nothing else. With no such variables the
     step is skipped.
   - **A runner of your own**, inside the network: `runs-on: self-hosted`.
   - **The machines take SSH from the internet.**

From a checkout, with `ansible-core` installed:

```sh
ansible-playbook playbooks/deploy.yml --check --diff   # the plan
ansible-playbook playbooks/deploy.yml                  # deploy
ansible-playbook playbooks/deploy.yml --limit servers  # one group, tag or host
ansible-playbook playbooks/status.yml
ansible-playbook playbooks/rollback.yml --limit edge-1
python3 -m unittest discover -s tests                  # the planner's tests
```

## What has been tried, and what has not

Tried, against one pfw host over SSH, from a repository `pfw new` made: the plan, a first deploy, a second
run that changes nothing, a changed policy and knob, a route and a first
policy added and removed, a health check that fails, a policy that does not
compile, policies that are not committed, and policies from a pinned remote
whose pin then moved.

Tried again the same way after the control page and the census were
added, from a new repository: a first deploy with the page, the census and
immutable mode; a run that changes nothing; `pfw up` on the machine and the
deploy that puts the page back; and immutable mode turned off and on by a
commit each, the page's route refusing every change while it was on.

Tried too, as a fleet of two machines on a tailnet, from a repository on
GitHub with a self-hosted runner: a pull request planned by the check
workflow, and its merge deployed by the deploy workflow to both machines,
one after the other. That deploy put a default policy and the census's tap
in place on trial and kept them, set the control page up on one machine to
reach both, and set a group's census. The role, playbooks
and workflows that ran are the ones here, file for file, but for the runner.

Not tried:

- **GitHub's own runners.** The workflows have run only on a self-hosted one.
- **A canary, or a batch.** Neither of the two machines was marked a
  canary, and two machines are one batch each.
- **A released pfw on the machines.** They ran a build installed by hand.
  A machine whose pfw has no census and no `pfw save` fails at the last
  task, the one for the census.
- **One run from nothing on GitHub.** The fleet on GitHub was made before
  the control page and the census, and given them afterwards; the run
  from `pfw new` above was deployed from a checkout.
- **Immutable mode on more than one machine.** The page of the machine
  that serves it was seen; a forwarded one was not.
- **A rule that cuts off SSH.** No deploy has carried one, so the trial
  that undoes it has not been seen to.

## Limits

- **A machine belongs to one fleet.** A deploy marks each machine with
  this repository's `pfw_fleet_id` (`pfw owner`, on the machine), and stops
  at one marked with another's. To claim such a machine for this fleet, deploy with
  `-e pfw_adopt=true`, or `-e pfw_adopt=web-1,web-2` for those and no
  other. A machine whose pfw is older than this is deployed
  to unmarked, and a repository with no `pfw_fleet_id` marks none:
  `pfw fleet id` gives it one.
- **An install needs a key, and sudo.** A machine with no pfw gets the
  installer run on it, and one not logged in to yeet is logged in, with
  the key in `YEET_API_KEY` where the deploy runs (a secret of the
  repository, for the workflows). The user a deploy logs in as needs `sudo`
  with no password for it. With no key, such a machine stops the deploy.
- **A policy is compiled when it reaches the first machine**, not on the
  pull request.
- **Interfaces are not part of a trial.** An `attach` or `detach` a deploy
  made stays when the rest is rolled back.
- **Going from shadow to enforce**, the policies change first and the trial
  starts with the enforcing: rolled back, the machine has the new
  policies in shadow mode.
- **Knobs are kept for the policies in place.** One set by hand for a
  policy this repository does not place is left alone.
