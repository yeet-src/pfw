# For an agent working in this repository

This repository is what a fleet of pfw firewalls runs. A merge to the default branch is
deployed to every machine. Change it through a pull request, never by
running `pfw` on a machine.

## Where things are

| path | what it holds |
|---|---|
| `policies/` | the policies, one `.pfc` file each, in directories by subject |
| `inventory/NAME.yml` | a machine and the group it is in, written by `pfw hosts add` |
| `inventory/group_vars/GROUP.yml` | what a group runs: policies, routes, knobs, shadow or enforce |
| `roles/`, `library/`, `playbooks/` | how a deploy is done. Leave these alone unless asked. |
| `mon/` | Prometheus and Grafana for the fleet, run with docker compose where someone wants to look. Not deployed. |

## Adding a rule

1. Write the policy at `policies/SUBJECT/NAME.pfc`. Start it with the
   comments pfw lists it by:

   ```
   // @description One sentence: what it blocks, and where.
   // @tags http, scrapers
   // @knob port  The port to guard.
   ```

   pfw's own guide to the language is `docs/writing-policies.md` in
   github.com/yeet-src/pfw.
2. Put it in place in one group's file, and say which group in the pull
   request. Use a group that has `pfw_shadow: true` unless told otherwise:
   there the rule is counted and blocks nothing.

   ```yaml
   pfw_routes:
     - policy: SUBJECT/NAME.pfc
       port: 8443
   ```

   `pfw_default` is the policy of every packet no route claims, and
   `pfw_first` is a list that runs on every packet before its own policy.
3. Give its knobs values under `pfw_knobs`, by the same path.
4. Run `python3 -m unittest discover -s tests` if you touched `library/`
   or `module_utils/`.
5. Open the pull request. Say what the rule blocks, what real traffic it
   might catch by mistake, and how you would tell.

## Using a rule someone else wrote

`pfw_remotes` in `inventory/group_vars/all.yml` names other repositories of
policies, each pinned to a commit. Use one of their policies as
`REMOTE:PATH`, such as `rules:http/crawlers.pfc`, wherever a policy goes.
Prefer that to copying the file here. Moving a pin to a newer commit is a
pull request of its own: say what changed in the policies this repository
uses.

## Rules for you

- **One policy, or one group's settings, to a pull request.** A deploy is
  undone as a whole.
- **Never turn `pfw_shadow` off in the pull request that adds a rule.**
  Enforcing is a second pull request, with the "would block" counts from
  `pfw status` in it.
- **Do not remove a policy file that a group still names.** The deploy
  stops at the first machine.
- **Do not edit `known_hosts`, the workflows or the secrets.**
- A policy that does not compile is refused by the first machine it
  reaches, and nothing changes there. That is a failed deploy, not a
  check: read your policy again before you open the pull request.
