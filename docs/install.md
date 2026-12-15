# Installing

## What you need

- **A Linux machine**, with kernel 6.1 or newer. `uname -r` prints yours. pfw
  does not run on macOS or Windows, except inside a Linux virtual machine.
- **Memory**: 1 GB with kernel 6.1, and 2 GB with a newer one. The kernel
  checks pfw's engine as it loads, and newer kernels use more memory for it:
  about 1 GB at its peak on Ubuntu 24.04 with kernel 7.0, where a machine
  with 1 GB never finishes starting pfw.
- **Administrator rights** on it (`sudo`). Attaching to a network interface
  is a privileged thing to do, and pfw installs under `/usr/local`.
- **`git` and `curl`.** Most systems have both; if not, they are in your
  package manager (`sudo apt install git curl`).
- **A [yeet](https://yeet.cx) account.** pfw runs on yeet. The installer
  installs it and asks you to log in.

## The installer

```sh
curl -fsSL https://raw.githubusercontent.com/yeet-src/pfw/master/install.sh | sh
```

What it does, in order, stopping at the first thing it cannot put right:

| step | what happens |
|---|---|
| linux | checks this is Linux, with `tar` and `git` |
| yeet | finds yeet; when it is missing, installs it with `curl -fsSL https://yeet.cx \| sh` |
| daemon | waits for yeet's background service to answer |
| login | checks this machine is logged in to yeet; when it is not, runs `yeet login` |
| pfw | downloads the pfw package from the latest release |
| install | puts `pfw` in `/usr/local/bin` and the service's files in `/usr/local/share/pfw`, with `sudo` |
| pull | clones the public policies with `pfw pull`; when they cannot be reached it says so and goes on |
| doctor | runs `pfw doctor` and shows you the result |
| up | starts the firewall |

<!-- diagram: install -->
```mermaid
flowchart TD
    start(["curl ... install.sh | sh"]) --> linux{"Linux?"}
    linux -->|"no"| stop1(["stops: pfw needs Linux"])
    linux -->|"yes"| yeet{"yeet installed?"}
    yeet -->|"no"| getyeet["install yeet"] --> daemon
    yeet -->|"yes"| daemon["wait for the yeet daemon"]
    daemon --> login{"logged in to yeet?"}
    login -->|"no, and YEET_API_KEY is set"| key["log in with the key"] --> get
    login -->|"no"| browser["yeet login, in your browser"] --> get
    login -->|"yes"| get{"run from a checkout?"}
    get -->|"yes"| build["build pfw"] --> place
    get -->|"no"| download["download the latest release"] --> place
    place["put pfw in /usr/local/bin<br/>and the service in /usr/local/share/pfw"] --> pull["pfw pull"]
    pull --> doctor["pfw doctor"]
    doctor --> up["pfw up"]
    up --> done(["the firewall is up, on lo,<br/>blocking nothing"])

    classDef stop fill:#450a0a,stroke:#f87171,color:#fef2f2
    classDef good fill:#052e16,stroke:#4ade80,color:#f0fdf4
    class stop1 stop
    class done good
```
<!-- /diagram -->

Each step prints a line. One that fails says what to do, and the installer
can be run again.

When it finishes, the firewall is **running and blocking nothing**. It is
attached to `lo`, the machine talking to itself, and has no policy. The
policies are on the machine, for `pfw ls` to list, and none is applied.
[Getting started](getting-started.md) takes it from there, and `pfw setup`
does its first steps for you.

It also installs tab completion for bash and zsh, which a new shell picks up.

### Options

Pass them after `sh -s --`:

```sh
curl -fsSL https://raw.githubusercontent.com/yeet-src/pfw/master/install.sh | sh -s -- --no-up
```

| option | effect |
|---|---|
| `--prefix DIR` | install under `DIR` instead of `/usr/local` (`DIR/bin/pfw`, `DIR/share/pfw`) |
| `--package SRC` | install this package, a file or a URL, instead of the latest release |
| `--no-login` | do not require a yeet login |
| `--no-pull` | do not clone the policies; get them later with `pfw pull` |
| `--no-up` | install only; start the firewall later with `pfw up` |

To install on a machine nobody is sitting at, set `YEET_API_KEY`: the
installer logs in with that key and opens no browser.

```sh
curl -fsSL https://raw.githubusercontent.com/yeet-src/pfw/master/install.sh | YEET_API_KEY=… sh
```

## Checking the install

```sh
pfw doctor
```

Every line should start with `✔`. A `▲` is something to look at; a `✘` has to
be fixed, and the fix is printed under it. See
[Troubleshooting](troubleshooting.md).

## From the source

```sh
git clone https://github.com/yeet-src/pfw.git
cd pfw
./install.sh
```

Run from a checkout, the installer builds pfw first, so it also needs `make`.
The build is described in [Developing](developing.md).

## Upgrading

```sh
pfw upgrade
```

It says so when you already have the latest release. Otherwise it downloads
it, replaces the command and the service's files, and restarts the firewall
onto it. Your interfaces, policy, knobs and shadow mode come back as they
were. Running the installer again does the same.

The firewall is down for the moment it restarts, and traffic is not filtered
during it. `pfw up` says so when it happens.

## Uninstalling

```sh
pfw uninstall            # keeps your settings and pulled policies
pfw uninstall --purge    # removes those too
```

It stops the firewall, lists what it will remove, and asks before removing
anything (`--yes` does not ask). yeet is left installed.

| path | what it holds |
|---|---|
| `/usr/local/bin/pfw` | the command |
| `/usr/local/share/pfw` | the service's files |
| `/var/lib/pfw` | what the firewall remembers across restarts |
| `/usr/local/share/bash-completion/completions/pfw`, `/usr/local/share/zsh/site-functions/_pfw` | tab completion |
| `~/.config/pfw` | your settings and your list of remotes; removed only by `--purge` |
| `~/.cache/pfw` | the policy repositories pfw has cloned; removed only by `--purge` |
