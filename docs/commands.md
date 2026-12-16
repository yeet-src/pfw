# Command reference

```
pfw [-C DIR] [--json | --color | --no-color] COMMAND [ARGS]
```

`pfw help` prints a summary, with your own settings filled in.

A **POLICY** is its number in `pfw ls`, or `name:path`
(`rules:http/crawlers.pfc`), or the path alone when you have one remote.

A **TIME** is a number and `s`, `m` or `h`: `90s`, `10m`, `1h`.

A **PLACE** is where a policy goes when several are in place at once. With
none named it is the default: for every packet no route claims.

| flag | the place |
|---|---|
| `--port [PROTO/]PORT` | a route: the packets to that port. `tcp` unless said: `--port 8443`, `--port udp/53` |
| `--proto PROTO` | a route: `tcp`, `udp`, or a protocol's number |
| `--dst ADDRESS[/LEN]` | a route: the packets to that address or prefix, IPv4 or IPv6 |
| `--iface IFACE` | a route: the packets arriving on that interface, which pfw must be attached to |
| `--first` | on every packet, before its own policy |
| `--default` | the default, for `pfw clear` to clear it alone |

The route flags combine into one route: `--dst 10.1.2.3 --port 22`. See
[Several policies at once](policies.md#several-policies-at-once).

Commands marked **saved** record what they changed, so a restart comes back
to it.

## The firewall

### `pfw up`

Makes the firewall service match the installed version, creating it if it is
missing, and starts it. Safe to run when it is already up: nothing restarts
unless the installed version changed, in which case it says so first.

### `pfw down`

Stops the firewall. Nothing is filtered until `pfw up`.

### `pfw restart`

`down`, then `up`. It comes back on the same interfaces with the same policy,
knobs and shadow mode. Counters, tracked connections and bans start over.

### `pfw status`

Whether it is up, the interfaces, the policies in place, the knobs you have
set, packet counts by verdict, and the busiest rules. Exits non-zero when the
firewall is down or does not answer.

### `pfw doctor`

Checks everything pfw depends on and says how to fix what is not right. Exits
non-zero when something has to be fixed. See
[Troubleshooting](troubleshooting.md).

### `pfw metrics`

On a terminal, the dashboard. Otherwise, a page of text. See
[Metrics](metrics.md).

### `pfw setup [--iface IFACE] [--policy POLICY] [--knob NAME=VALUE]... [--yes]` — saved

From a fresh install to a policy in shadow mode, asking as it goes:

1. starts the firewall if it is down, and turns shadow mode on;
2. lists the interfaces and asks which to filter, suggesting the one the
   default route uses; attaches to it and lets go of the others;
3. pulls the remotes, lists the policies and asks which. A word narrows the
   list and asks again; Enter leaves the policy for later;
4. shows the policy's knobs and asks for values;
5. applies the policy, in shadow mode.

Nothing it does blocks anything, and it ends by saying how to enforce. An
option answers its question in advance; `--yes` takes the suggestion for
every question not answered, and asks nothing. It can be run again.

### `pfw logs`

Follows what the firewall says, as it says it: what it restored when it
started, each change it was asked for, and a trial going back. Ctrl-C
leaves, and the firewall keeps running. It keeps no history, so this is from
now on; to see a start, run it and `pfw restart` from another terminal.

### `pfw upgrade [--force]`

Moves to the latest release: downloads it, replaces the command and the
service's files, and restarts the firewall onto it. Says so and does nothing
when you already have the latest; `--force` installs it again anyway.

### `pfw uninstall [--yes] [--purge]`

Stops the firewall and removes pfw: the service, the command, the service's
files, the shell completions and the saved state. It lists what it will
remove and asks first; `--yes` does not ask. Your settings, remotes and
pulled policies are kept unless you add `--purge`. yeet is left installed.

## Interfaces

### `pfw interfaces`

Lists the machine's interfaces: which pfw is attached to, each one's state
and addresses, which the default route goes through, and which another XDP
program already holds. Ends with the command to attach to the one traffic
from the network arrives on, when pfw is not on it. `pfw ifaces` is the same,
and so is `pfw attach` with nothing after it.

### `pfw attach IFACE... [--fit]` — saved

Attaches to these interfaces as well. Name them with spaces between, or
commas: `pfw attach eth0 eth1`.

### `pfw detach IFACE...` — saved

Lets go of these interfaces. Detaching the last leaves pfw running and
filtering nothing.

See [Interfaces](interfaces.md).

### `pfw fit IFACE...`

Changes an interface's MTU and queues where its driver refuses pfw with the
ones it has, now and at every boot. AWS's driver (`ena`) is the one it knows:
the MTU goes down to 3498, and half of the queues are left for XDP. Any other
interface is left as it is. It attaches pfw too, if pfw was waiting for the
interface.

`pfw attach` asks to do this when it is needed, and does it without asking
with `--fit`.

A lower MTU makes large transfers inside AWS less efficient, and fewer queues
means fewer CPU cores receive packets. The network can drop for a moment.

| | |
|---|---|
| `--check` | say what would change, and change nothing |
| `--now` | not at every boot |
| `--undo` | stop setting them at boot: the interface's own come back at the next one |

It needs `ethtool`, and systemd for the boots: a service named
`pfw-fit@IFACE`, which runs before yeet starts pfw.

## Policy repositories

### `pfw remote ls`

The remotes, their URLs, and the commit each is at.

### `pfw remote add NAME URL [-r REF]`

Names a git repository of policies. `REF` is a branch, tag or commit; without
it, the repository's default branch.

### `pfw remote rm NAME`

Forgets a remote and deletes pfw's copy of it.

### `pfw pull [NAME]`

Fetches one remote, or all, and says what changed. Changes nothing about what
is running.

### `pfw ls [NAME] [WORD...] [--tag TAG] [--severity LEVEL] [--check]`

Lists the policies, in groups by directory: number, name, description, CVEs,
severity, tags and knobs, with the one in place marked. It reads each
policy's opening comments and does not compile it, so it is quick however
many there are.

`--check` (`-c`) compiles each one as well, and adds whether it is sound, how
many rules it has and what each knob holds. `pfw apply` compiles the policy it
is given either way, and refuses one that does not compile.

Narrowed by a remote's `NAME`; by any `WORD`, looked for in the name,
description, CVEs, tags and what is patched; by `--tag` (`-t`); and by
`--severity` (`-s`). They combine. A policy keeps its number however the
list is narrowed.

See [Using policies](policies.md).

## The policy in place

### `pfw apply [POLICY]` — saved

Checks a policy and puts it in place, replacing the one that was. With no
policy named, on a terminal, it lists them and asks. `pfw load` is the same
command.

### `pfw apply -f FILE` — saved

The same, from a file.

### `pfw apply POLICY PLACE` — saved

Puts the policy in a place of its own, beside the ones in the other places.
On a route it replaces the policy that route had. With `--first` it joins
the end of the chain run first, or replaces itself there if it is already
in it.

### `pfw clear` — saved

Removes every policy. Everything passes.

### `pfw clear PLACE` — saved

Removes what is in that place: one route's policy, the whole chain run
first, or with `--default` the default. The other policies go on. Fails
when nothing is there.

### `pfw shadow` — saved

Turns on shadow mode: verdicts are counted, nothing is blocked.

### `pfw enforce` — saved

Turns it off: verdicts are enforced.

### `pfw offenders`

Lists the source addresses the policies stopped, the most recent first, with
how often and by which rule. Only packets a policy called `log()` for before
deciding are listed: the firewall otherwise counts and keeps no address. The
list is kept in memory, at most 1024 sources, and starts over with the
firewall.

### `pfw enforce --confirm [TIME]`, `pfw apply POLICY --confirm [TIME]`

The same, **on trial**: the change is made now and undone after `TIME`
(`10m` when left out) unless `pfw confirm` comes first. What is saved is
what was running before, until it is confirmed.

### `pfw confirm` — saved

Keeps what is on trial. Fails when nothing is.

### `pfw owner`, `pfw owner claim ID [--name NAME] [--origin URL] [--commit COMMIT] [--by WHO] [--take] [--dry-run]`, `pfw owner release`

The fleet this machine belongs to. A deploy marks a machine with its
fleet's ID, in a file beside the saved state (`/var/lib/pfw/fleet`), and a
deploy from another fleet stops at it: two fleets on one machine undo each
other, and neither says so.

`pfw owner` says whose the machine is. `pfw status` has it as a line, and
`pfw --json status` as `"fleet"`, so whatever asks a machine for its status
is told. After a change made by hand, `pfw` says the next deploy puts it
back.

`claim` is what a deploy runs. It writes the file for the same fleet or
for a machine no fleet has, and fails for another's unless `--take` is
given; `--dry-run` says which it would be and writes nothing. `release`
removes the file. A fleet's ID is `pfw_fleet_id` in its
`inventory/group_vars/all.yml`, which `pfw new` writes and `pfw fleet id`
prints, making one where there is none.

The file is a note between deploys and not a lock: whoever has `sudo` on
the machine can remove it, and `pfw apply` there still works.

### `pfw rollback` — saved

With a trial pending, undoes it now. Otherwise puts back the policies as
they were before the last change, each in its place; a second `rollback`
returns.

See [On trial](policies.md#on-trial).

## Knobs

### `pfw knob ls [POLICY]`

The knobs of a policy: what each holds, whether you set it, what it is for.
Without `POLICY`, every policy in place, each with where it is.

### `pfw knob set [POLICY] NAME VALUE` — saved

Sets a knob for that policy. On a policy in place it takes effect on the
next packet. Without `POLICY`, it is the policy in place that has a knob of
that name; when several do, name one.

### `pfw knob unset [POLICY] NAME` — saved

Puts a knob back to the policy's default.

See [Knobs](knobs.md).

## Settings

### `pfw config ls`

Every setting, its value, and whether it is the default, set, or from the
environment. `pfw config` alone does the same.

### `pfw config get KEY`

One setting's value.

### `pfw config set KEY VALUE`

Sets it.

### `pfw config unset KEY`

Back to the default.

The keys are `url`, `service`, `source`, `cache` and `yeet`. See
[Configuration](configuration.md).

## A fleet

Many firewalls, kept in one git repository and deployed over SSH with
Ansible. These commands write files in that repository and ask no firewall
anything. [A fleet](fleet.md) walks through them; the repository's own
`README.md` covers the deploy and what GitHub needs.

### `pfw new DIR`

Makes the repository at `DIR`, which must be empty or not there yet: an
example group and policy, the GitHub workflows and a guide for an agent
adding rules, with the fleet's ID and the version of this pfw in its
`all.yml`. It is a git repository with nothing committed. The playbooks a
deploy runs are this pfw's own, and the fleet holds no copy of them;
`pfw fleet mon` runs Prometheus and Grafana for it.

### `pfw menuconfig --web [--listen ADDRESS[:PORT]] [DIR]`, `pfw webconfig [DIR] [--listen ADDRESS[:PORT]]`

The menus of `pfw menuconfig`, as a page in a browser: the two commands are
the same, and the **Web** row of the menus leaves them for it. It starts a small
server on this machine, prints the address to open, and runs until Ctrl-C.
With no `DIR` it works in the fleet the current directory is in. It needs
Node, and for a plan or a deploy, Ansible. In a checkout the page has to
be built first: `make`, or
`npm --prefix web ci && npm --prefix web run build:webconfig`.

The page is the fleet's files: what the firewalls should run. It is not
the control page, which shows the firewalls as they run and changes them.
A machine's pfw serves that one, and this page's Control page tab says
which.

This page reads each firewall and does not change one. Its server asks
every machine for `pfw --json status` over SSH, as a deploy logs in, held
to the fleet's `known_hosts`. So Machines says of each machine whether it
runs what its files say, and each difference can be kept, written into its
group's file, or put back with a deploy.

| tab | what it does |
|---|---|
| Machines | each machine, its policy, its mode, and whether it runs what its files say; add machines from AWS, from Tailscale or by address; try another user where SSH refuses the login; claim a machine of another fleet's for this one, at the next deploy; tag, untag, remove |
| Policies | for each group or tag: the policy it runs, chosen from a list that can be searched, with its knobs, and shadow mode or enforce. Folded below, with what each is set to: more policies (the ones run first, and the routes), the safety checks (the trial, the health URLs and commands), the interfaces, network card changes, and the census |
| Deploy | what is not committed, as a diff; commit it; the yeet key, when a machine has no pfw or is not logged in; the plan and the deploy, with Ansible: each machine and what changed on it or why it failed, read from what Ansible prints, which is a click away |
| Settings | what is set up once: the remotes; GitHub (the repository, how the workflows reach the machines, the deploy key as a secret, the environment production); the machine that serves the control page, and immutable mode; and the tools this page uses |

It writes the fleet's files as the menus do, through `pfw fleet` and
`pfw hosts`, so `git diff` shows what the page did and the two can be used
on the same fleet.

The lists of machines come from the `tailscale` and `aws` commands on the
machine that serves the page, with the access they have there. What the
GitHub settings do on GitHub is done with the `gh` command there, as the
account `gh` is logged in to, which the page names before anything is sent.

**Whoever opens the page can deploy to every machine.** It listens on
`127.0.0.1:7778` unless `--listen` names another address, and the address
it prints ends in a token that every request has to carry. Open it over
SSH (`ssh -L 7778:127.0.0.1:7778 HOST`), or give `--listen` an address
only you reach, such as the machine's Tailscale one. It is served over
HTTP: on a network you do not trust, the token can be read on the way.

### `pfw fleet plan [--limit HOSTS] [--claim[=NAME,NAME]]`, `pfw fleet deploy`, `pfw fleet status`, `pfw fleet rollback --limit HOST`, `pfw fleet check`, `pfw fleet mon [up|logs|down]`

What is done to a fleet's machines. `plan` shows what a deploy would
change, `deploy` makes it, `status` asks every firewall, `rollback` undoes
a machine's last change, and `check` reads the fleet's files as a deploy
would without reaching a machine. Both `plan` and `deploy` stop at a
machine another fleet deployed to last. `--claim=web-1,web-2` claims
those two for this fleet, and `--claim` every one the deploy goes to. `mon` runs Prometheus and Grafana for
the fleet. The menus, the page and the fleet's GitHub workflows all run
these.

The playbooks they run are pfw's own, beside the command, on the fleet's
inventory. A fleet's repository holds its machines and its policies and no
copy of the playbooks: a copy is as old as the day it was made. A fleet
that holds a `roles/` or a `library/` of its own has it used before pfw's,
which is how a fleet changes one.

### `pfw fleet version [VERSION]`, `pfw fleet migrate [VERSION]`

A fleet says which pfw it uses: `pfw_version` in its
`inventory/group_vars/all.yml`, as a release is tagged. That one word is
the playbooks a deploy runs, the pfw that runs them, and the pfw a deploy
installs on a machine, or moves a machine to. `pfw fleet plan` and
`deploy` are refused by a pfw of another version, and the fleet's
workflows fetch that release before they run. Moving a fleet to another
pfw is a commit that changes the word.

`version` prints it, or with a `VERSION` sets it, and replaces the
fleet's workflows with this pfw's, on the runner they had: they are the one
part of pfw a fleet holds, since GitHub reads them there. `migrate` is for a fleet
an older pfw made, which holds a copy of the playbooks: it takes the copy
out, replaces the workflows with pfw's, and sets the version. A copy that
differs from pfw's is older far more often than it is changed on purpose,
and the two cannot be told apart, so all of it goes: `--keep roles` leaves
a part, which is then used before pfw's. It commits nothing, and git has
what went.

### `pfw fleet show`, `pfw fleet tools`, `pfw fleet found tailscale|aws`, `pfw fleet origin URL|-`, `pfw fleet runner LABEL`, `pfw fleet group GROUP`, `pfw fleet control NAME|-`, `pfw fleet immutable true|false`, `pfw fleet remotes`, `pfw fleet policy POLICY`

What `pfw webconfig` reads and writes the fleet's files with, for any
other front end to use. `tools` says of Node, Ansible, Tailscale, AWS and
`gh` whether each is on this machine with the access it needs; `pfw doctor`
prints the same in a fleet's directory, and the page shows it at its top. `show` prints what the files hold as lines of
fields with tabs between; `group` and `remotes` take theirs on stdin in the
same lines; the head of that part of `bin/pfw` lists them. A group is
written whole: what stdin does not say of it is left out of its file.

### `pfw menuconfig [-T | --web] [DIR]`

Sets a fleet up from menus, making it first when `DIR` is not there. With
no `DIR` it works in the fleet the current directory is in.

On a terminal the menus are full-screen, as the kernel's `make menuconfig`
is, and read as its do: a row ending in `--->` leads to another menu, `[*]`
and `[ ]` are a setting that Enter turns on and off, `(value)` is one that
Enter asks for, and any other row does something. Arrows move, Enter
selects, and Escape goes back. Each machine and each remote is a row of its
own. Every change is written to the fleet's files as it is made, and on the
way out it asks whether to commit what changed. They are drawn by `dialog`, or by `whiptail` where that is what is
installed. `-T` gives the same menus as lines of text, answered a line at a
time. That is also what you get with neither installed, and when the input
is not a terminal, so a script can give the answers.

| menu | what it does |
|---|---|
| machines | add one, import from Tailscale or AWS, tag, untag, remove |
| control page | names the one machine whose pfw serves the control page, for every firewall of the fleet |
| groups | for each group or tag: enforce or shadow mode, the trial, the interfaces, the default policy, the policies that run first, the routes, the knobs, the health checks, and the census (see [the census](census.md)) |
| remotes | the other repositories of policies, and the commit each is pinned to |
| github | where the repository is pushed, what the workflows run on, the deploy key secret, the `production` environment |
| plan, deploy | what a deploy would change, and the deploy, with Ansible |
| commit | commit what the menus changed |

Every answer is written to the fleet's files as it is given, so
`git diff` shows what the menus did and `git checkout` undoes it. A group's
file is rewritten in the menu's own shape: the comments above its settings
go, and a setting the menu does not know is kept.

Policies are chosen from the fleet's own and from the remotes pulled on
this machine (`pfw pull`), with what each says about itself; any other is
named as `REMOTE:PATH`. The deploy key and the environment are set through
the `gh` command, and only when you choose them.

### `pfw hosts add NAME [USER@]ADDRESS[:PORT] [--group GROUP] [--tag TAG]... [--canary] [--no-scan]`

Adds a machine, as `inventory/NAME.yml`.

- `--group` is the group that says what the machine runs, in
  `inventory/group_vars/GROUP.yml`. It can be left out while the fleet has
  one group. A group that is new gets a file in shadow mode.
- `--canary` makes it one of the machines a deploy reaches first.
- `--tag` marks it, as `prod` or `stage` say. It can be given more than
  once, or as `--tag prod,web`. See `pfw hosts tag`.
- The machine's SSH host key is fetched with `ssh-keyscan` and added to
  `known_hosts`, which the deploy holds every machine to. Check the key is
  the one you expect. `--no-scan` leaves that to you.

### `pfw hosts ls [--tag TAG]`

The machines: where each is, its group, whether it is a canary, and its
tags. `--tag` lists only the machines with that tag.

### `pfw hosts user NAME USER`

Changes the user a deploy logs in to a machine as, as when SSH refused the
one it was added with. `-` takes it away, and your own username is used. An
AWS instance is then asked for its interface, as when it is added.

### `pfw hosts interfaces NAME IFACE...`

Says which interfaces pfw is attached to on one machine, over what its
group says. `-` takes that away, and the group's are used.

### `pfw hosts tag TAG NAME...`, `pfw hosts untag TAG NAME...`

Marks machines with a tag of your own, or takes it off. A name may be a
pattern, in quotes: `pfw hosts tag prod 'nginx-*' bastion`.

A tag is letters, digits and underscore. It is a group to Ansible, so:

- **a deploy can be limited to it:**
  `ansible-playbook playbooks/deploy.yml --limit prod`, or the `limit` box
  of the ops workflow;
- **it can have settings of its own**, in `inventory/group_vars/TAG.yml`:
  `pfw_shadow: true` in `stage.yml` puts every staging machine in shadow mode.
  Where a tag and the machine's group both set the same thing, give the
  one that should win `ansible_group_priority: 10` in its file.

A tag cannot have the name of a group machines are in, and `canary` is the
tag `--canary` gives.

### `pfw hosts rm NAME`

Takes a machine out, and its key out of `known_hosts`. Its firewall is left
as it is.

### `pfw hosts inventory tailscale [--tag TAG]`, `pfw hosts inventory aws [--tag KEY=VALUE] [--region REGION] [--private]`

Lists what is out there and changes nothing: the machines `hosts import`
would look at, each with its address, its Tailscale tags or its instance
id, and whether the fleet already holds it. It works outside a fleet too,
and then says nothing about one.

```
  web-1  web-1.tail1.ts.net  edge  in the fleet, in servers
  db-1   100.64.0.3          offline
1 not in the fleet: pfw hosts import tailscale adds them
```

### `pfw hosts import tailscale [NAME...] [--tag TAG]`

Adds the Linux machines of your tailnet, this one included, each under the
name Tailscale knows it by and at its MagicDNS name, or at its Tailscale
address when it has none. `--tag edge`
takes only the machines tagged `tag:edge`. It reads `tailscale status`, so
Tailscale has to be running and logged in here, and it needs `jq`.

### `pfw hosts import aws [NAME...] [--tag KEY=VALUE] [--region REGION] [--private]`

Adds the running EC2 instances, each by its `Name` tag, or its instance id
when it has none, at its public address. `--private` takes the private
address instead, which is also used for an instance with no public one.
`--tag role=edge` takes only the instances with that tag. It asks the `aws`
command, with the account and the region that is set up to use.
`--region all` asks every region the account has, and says which did not
answer. The fleet page does that unless a region is named there.

Instances that share a name get the end of their id after it:
`web-aaaa111`. One that is in the fleet is known by its id, also once its
address changes. Each machine's file is given what its group cannot know:

| | |
|---|---|
| `pfw_control_listen` | its private address. The public one is not on the machine, so pfw cannot listen there. The security group has to let the machine that serves the control page reach port 9477. |
| `pfw_interfaces` | the interface its traffic arrives on, where the group says another. The machine is asked over SSH. |
| `pfw_fit_interfaces` | `true`, where its driver refuses pfw with AWS's MTU and queues: see [`pfw fit`](#pfw-fit-iface). |

Names narrow either import, and `hosts inventory`, to those machines. A
name may be a pattern, in quotes so the shell leaves it alone:
`pfw hosts import tailscale 'nginx-*' bastion`.

Both imports take the options of `hosts add` that apply to every machine:

| option | effect |
|---|---|
| `--group GROUP` | the group the machines go in |
| `--user USER` | the user SSH logs in as |
| `--no-scan` | do not fetch SSH host keys |
| `--dry-run` | list what would be added, and add nothing |

A machine whose name is already in the fleet is left as it is, so an import
can be run again to pick up new machines. It does not remove the ones that
are gone: `pfw hosts rm` does. A name is put in lower case, with a dash for
anything a file name cannot hold.

`pfw hosts` works in the fleet the current directory is in. `-C DIR` names
another: `pfw -C ~/fleet hosts ls`.

## Options

| option | effect |
|---|---|
| `-C DIR` | the fleet `pfw hosts` works in, in place of the one the current directory is in |
| `--json` | print the firewall's reply as JSON |
| `--color` | color even when the output is not a terminal |
| `--no-color` | never color; the `NO_COLOR` environment variable does the same |
| `-h`, `--help` | the summary |

They go before the command: `pfw --json status`.

## Tab completion

Installed with pfw, for bash and zsh: commands, options, interfaces,
remotes, policies by name and a policy's knobs. Open a new shell after
installing. bash needs the `bash-completion` package, which most systems
have.

## Exit status

| status | meaning |
|---|---|
| 0 | it worked |
| 1 | it did not: the firewall refused, is down, or `doctor` found something to fix |
| 2 | the command was not understood; the summary is printed |
