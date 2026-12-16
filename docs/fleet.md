# A fleet

Many firewalls, kept in one git repository. The repository holds the
machines, what each group of them runs, and the policies; a deploy makes
every machine match it, over SSH, with Ansible. A firewall is then changed
by a commit, so a change has an author and a review, and can be undone
with `git revert`.

Three commands keep the repository:

| command | what it does |
|---|---|
| `pfw new DIR` | makes the repository |
| `pfw menuconfig [DIR]` | sets it up from menus, making it first if it is not there |
| `pfw hosts ...` | adds, lists, tags and removes its machines, from the command line |

None of them asks a firewall anything. They write files in the repository,
and the deploy is what reaches the machines. They run wherever `pfw` is
installed.

## What you need

- **On each machine:** pfw installed and up ([Installing](install.md)), and
  a user that SSH logs in as who can run `pfw`. The deploy does not install
  pfw.
- **Where you work:** `pfw` and `git`. `dialog` or `whiptail` makes the
  menus full-screen. `ansible-core` is needed to plan or deploy from this
  machine, `gh` for the menu to set GitHub up, `tailscale` and `jq` to
  import machines from a tailnet, and `aws` to import them from EC2. Each
  is asked for only when you choose what needs it.

## `pfw new`: make the repository

```sh
pfw new fleet
```

```
✔ a fleet at fleet
  pfw -C fleet hosts add NAME [USER@]ADDRESS --group servers  add a machine
  inventory/group_vars/servers.yml  what the servers group runs
  README.md  the deploy, and what GitHub needs
```

`fleet` must be empty or not there yet. What is made is a git repository
with nothing committed, on the branch your git starts a repository on:

```
inventory/NAME.yml               a machine: its group and where SSH finds it
inventory/group_vars/all.yml     what every machine has: the trial, the remotes
inventory/group_vars/servers.yml what the example group, servers, runs
policies/                        the fleet's own policies, with an example
known_hosts                      each machine's SSH host key
playbooks/                       deploy, status, rollback
.github/workflows/               check on a pull request, deploy on merge, ops by hand
mon/                             Prometheus and Grafana for the fleet: make mon
AGENTS.md                        how an agent adds a rule
README.md                        the deploy, and what GitHub needs
```

It starts safe: every machine is in shadow mode (`pfw_shadow: true` in `all.yml`)
unless its group says otherwise, and a change to a firewall that enforces
is made on trial.

## `pfw menuconfig`: set it up from menus

```sh
pfw menuconfig fleet      # or, inside the fleet: pfw menuconfig
```

With no fleet at `fleet`, or none where you are, it asks where to make one
and makes it, so `pfw new` can be skipped.

On a terminal the menus are full-screen and read as the kernel's
`make menuconfig` does:

```
      Machines (2)  --->
      Groups: what the machines run (servers)  --->
      Remotes: where policies come from (rules)  --->
      GitHub: deploys from Actions (ubuntu-latest)  --->
      Plan: show what a deploy would change
      Deploy from this machine
      Commit the 3 files changed
(edge-1) Control page: the machine that serves it, for every firewall
[ ] Immutable mode: the control page changes nothing
```

| a row that | is |
|---|---|
| ends in `--->` | another menu |
| begins `[*]` or `[ ]` | a setting that is on or off; Enter turns it |
| begins `(value)` | a setting that holds a value; Enter asks for another |
| has none of those | something done when you press Enter |

Arrows move, Enter selects, and Escape goes back.

| menu | what you do there |
|---|---|
| Machines | add one, import from Tailscale or AWS, tag, untag, remove |
| Groups | for each group or tag: enforce or shadow mode, the trial, the interfaces, the default policy, the policies that run first, the routes, the knobs, the health checks, and [the census](census.md) |
| Remotes | the other repositories policies come from, and the commit each is pinned to |
| GitHub | where the repository is pushed, what the workflows run on, the deploy key secret, the `production` environment |
| Plan, Deploy | what a deploy would change, and the deploy, from this machine |
| Commit | commit what the menus changed |
| Control page | the one machine whose pfw serves [the control page](security.md#one-page-for-several-firewalls) for every firewall |
| Immutable mode | the control page reads and changes nothing ([Security](security.md#immutable-mode)) |

Three things to know about it:

- **Every answer is written to the fleet's files as it is given.**
  `git diff` shows what the menus did and `git checkout` undoes it.
- **A deploy sends what is committed.** On the way out the menus ask
  whether to commit what changed.
- **A group's file is rewritten in the menu's own shape.** The comments
  above its settings go; a setting the menu does not know is kept.

Policies are chosen from the fleet's own and from the remotes pulled on
this machine (`pfw pull`), each with what it says about itself. Any other
is named as `REMOTE:PATH`.

### Without a full screen

`pfw menuconfig -T` gives the same menus as lines of text, answered a line
at a time:

```
pfw fleet configuration  The fleet at /home/you/fleet. ...
  1      Machines (0)  --->
  2      Groups: what the machines run (servers)  --->
  ...
  q      quit

choose >
```

That is also what you get with neither `dialog` nor `whiptail` installed,
and when the input is not a terminal, so a script can give the answers.
When the answers run out the menus end.

## By hand

Everything the menus do is a file, so it can be done without them.
`pfw hosts` keeps the machines:

```sh
cd fleet
pfw hosts add edge-1 deploy@203.0.113.10 --canary       # a deploy reaches a canary first
pfw hosts add edge-2 deploy@203.0.113.11
pfw hosts import tailscale --tag edge --user deploy     # or: the machines of your tailnet
pfw hosts import aws --tag role=edge --user admin       # or: the running EC2 instances
pfw hosts tag prod edge-1 edge-2                        # a tag of your own: deploy --limit prod
pfw hosts ls
```

Adding a machine fetches its SSH host key into `known_hosts`, which the
deploy holds every machine to. Check each key is the one you expect.

What a group runs is its file, `inventory/group_vars/GROUP.yml`:

```yaml
pfw_interfaces: [eth0]
pfw_shadow: true                  # shadow mode: counted, nothing blocked. false enforces
pfw_default: http/scrapers.pfc    # a path under policies/, or REMOTE:PATH
pfw_knobs:
  http/scrapers.pfc:
    port: 80
pfw_health_urls:                  # optional: a site of yours that should keep answering
  - "http://{{ ansible_host }}/"
```

That file is the whole state: a route, a first policy or a knob that is in
place on a machine and not in the file is removed by the next deploy.

## Deploying

From the fleet's directory, with `ansible-core` installed, or from the
Plan and Deploy rows of the menus:

```sh
ansible-playbook playbooks/deploy.yml --check --diff   # the plan: what would change
ansible-playbook playbooks/deploy.yml                  # deploy
ansible-playbook playbooks/deploy.yml --limit prod     # one group, tag or machine
```

A deploy goes to the canaries first, then to the rest a quarter at a time.
On each machine a change to a firewall that enforces is made on trial; the
deploy checks the machine still answers, runs the group's health checks,
and only then confirms. A check that fails rolls the change back and stops
the deploy before the next machine. A health URL is asked before the change
as well, and one that did not answer then is not used: it cannot say what
the change did.

From GitHub, a pull request is planned by the check workflow and a merge
to the default branch deploys. That needs the repository on GitHub, an SSH
key the machines accept in the secret `PFW_DEPLOY_KEY`, and a runner that
can reach the machines' SSH port. The GitHub menu sets each of them.

The repository's own `README.md`
([`contrib/ops/README.md`](../contrib/ops/README.md) here) has the rest:
every setting of a group, policies pinned from other repositories, what a
deploy does step by step, the control page for the whole fleet, and what
has been tried and what has not. It calls itself a candidate: read that
last part before trusting it with machines that matter.

## See also

- [Command reference](commands.md#a-fleet): every option of `pfw new`,
  `pfw menuconfig` and `pfw hosts`.
- [The census](census.md): which attacks arrive that no policy in place
  stops, for a group.
- [Security](security.md): the control page for several firewalls, and
  immutable mode.
- [Deploying, step by step](deploy.md): one machine, by hand.
