# The operator's page: what is left

`pfw webconfig` began as the fleet's menus in a browser. The aim is one
page an operator runs on their own machine: add machines, say what they
run, and deploy. Watching them is the control page's.

- [x] **1. Two pages.** The control page and this page are built from
  web/, with one lib and one set of components, as two builds. A yeet
  service serves the control page and cannot write files; Node serves this
  one, where the fleet's repository is. This page reads each firewall's status over SSH and changes none, so
  immutable mode has nothing here to hold.
  - [ ] One SSH command a machine every ten seconds is cheap with a shared
    connection, but a fleet of hundreds wants one long-lived channel a
    machine, or asking only the machines on screen.
  - [x] The two pages share the page's parts (buttons, cards, tables) and
    the stylesheet from web/src/lib, with no copy.
- [x] **2. Live and config, closed.** Each machine says whether what it
  runs is what its group's file says, and a difference can be kept: written
  into the group's file with a click.
  - [ ] A tag's file and its group's are merged in a fixed order here;
    Ansible's `ansible_group_priority` is not read.
- [x] **3. A deploy installs pfw.** A machine that has none gets the
  installer run on it, and one not logged in to yeet is logged in, with a
  yeet API key the deploy is given: typed into the page, or in
  `YEET_API_KEY`. The page says of a machine that does not answer why it
  does not: no pfw yet, not logged in, SSH refused.
  - [x] The install has been seen to run: a machine with yeet and no pfw,
    with no key, a wrong key and a real one.
  - [ ] The key is held in the server's memory and typed again after a
    restart. A container wants it from a secret.
  - [ ] Say of a tailnet machine whether a deploy could log in to it before
    it is added: its host key is not known until then.
- [ ] **4. One word for a thing.** A tag that has a file is a group. Choose,
  and say it the same in the command, the menus, the page and the docs.
  - [x] "Shadow mode", "rehearse" and "dry run" were one idea with three
    names. It is shadow mode everywhere.
- [ ] **5. One machine is a fleet of one.** `pfw apply` on a machine and a
  group's file in a repository are two ways to think. The page should serve
  both: a single firewall with no repository, and then many.
- [ ] **6. One place to look.** Traffic is in the control page, the fleet's
  metrics in Grafana, and a terminal has its own. The control page is the
  answer; Grafana is the export for those who run it already.
- [x] **Many machines.** Every list is found in by name, narrowed to what
  wants looking at, which is first, and scrolls in its own box: machines,
  the tailnet, a run's results. A run tells machines that
  came out the same way once. Machines are ticked and planned for,
  deployed to, tagged or removed together.
- [ ] **A container.** The server, the page, Ansible and the pfw command in
  one image, with Tailscale inside it, the fleet's repository and an SSH
  key mounted: run from any machine, a Mac included.
- [x] **A fleet is kept with a version of pfw.** `pfw_version` in a fleet's
  all.yml is the playbooks a deploy runs, the pfw that runs them and the
  pfw a deploy installs. A fleet holds no copy of the playbooks, and
  `pfw fleet migrate` takes an older fleet's copy out.
  - [x] A deploy that moves a machine from one pfw to another has been seen
    to run: v0.8.0 to v0.8.1 and back, and a fleet of five to v0.9.0 from
    GitHub.
  - [x] The workflows fetch a release that has `pfw fleet plan`: v0.9.0.
  - [ ] An image of pfw, Ansible and Node at each release, for the
    workflows and for an operator's machine, would hold Ansible to a
    version too.
  - [ ] contrib/ops/README.md is as it was written for a fleet that held a
    copy, under a note that says so.
- [ ] **The menus reach all of it.** `pfw menuconfig` sets up what the page
  does but for these, which only the page has:
  - [ ] The Tailscale identity for GitHub's runner, and "joins your
    tailnet" as a runner to choose.
  - [ ] Taking over a machine another fleet deployed to (`--adopt`).
  - [ ] The yeet API key a deploy installs pfw with, which the menus take
    only from `YEET_API_KEY`.
  - [ ] Moving the fleet to this pfw's version, and migrating a fleet an
    older pfw made.
  - [ ] Each machine as it runs: what differs from its files, keeping a
    difference, and the fleet it belongs to.
  - [ ] A plan or a deploy told as machines and what changed on each, not
    Ansible's output as it prints.

  Most are a `pfw fleet` command already, so the menus want rows, not new
  machinery.
