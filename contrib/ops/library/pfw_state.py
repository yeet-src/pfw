#!/usr/bin/python
"""Makes the pfw firewall on a host match a described state."""
from __future__ import absolute_import, division, print_function

__metaclass__ = type

DOCUMENTATION = r"""
module: pfw_state
short_description: Make a pfw firewall match a described state
description:
  - Reads what the firewall is doing from C(pfw --json status), works out the
    C(pfw) commands that bring it to the state described, and runs them.
  - What is in place and not described is removed.
  - With O(trial), a change that enforces is left on trial. The caller runs
    C(pfw confirm) once it has checked the host, and the firewall undoes
    the change by itself if nobody does.
  - Supports check mode and diff mode.
options:
  interfaces:
    description: The interfaces to be attached to. Left alone when omitted.
    type: list
    elements: str
  shadow:
    description: Rehearse only. Verdicts are counted and nothing is blocked.
    type: bool
    default: true
  default:
    description: The policy of every packet no route claims.
    type: str
  routes:
    description: Policies for some packets only. Each names O(routes[].policy)
      and at least one of port, proto, dst and iface.
    type: list
    elements: dict
    default: []
  first:
    description: The policies that run on every packet first, in order.
    type: list
    elements: str
    default: []
  knobs:
    description: Knob values, by policy and then by knob name.
    type: dict
    default: {}
  trial:
    description: How long an enforcing change stays on trial, such as V(10m).
    type: str
  remote:
    description: The pfw remote that holds this repository's policies.
    type: str
    default: ops
  repo:
    description: The bare git repository on the host that the remote clones.
    type: path
    required: true
  commit:
    description: The commit of this repository being deployed.
    type: str
    required: true
  remotes:
    description: The other pfw remotes policies are taken from, by name, each
      with the C(ref) it is pinned to. The role adds and pulls them; here the
      ref says what a policy of theirs is compared against in check mode.
    type: dict
    default: {}
  prefix:
    description: Where the policies are inside the repository, with a
      trailing slash. A policy named without a remote is looked for there.
    type: str
    default: policies/
"""

RETURN = r"""
commands:
  description: The pfw commands of the plan, in order.
  type: list
  returned: always
trial:
  description: Whether a trial was left pending for C(pfw confirm).
  type: bool
  returned: always
"""

import json
import os

from ansible.module_utils.basic import AnsibleModule
from ansible.module_utils.pfw_plan import DEFAULT, plan, policies_of, render, route_spec


def main():
    module = AnsibleModule(
        argument_spec=dict(
            interfaces=dict(type="list", elements="str"),
            shadow=dict(type="bool", default=True),
            default=dict(type="str"),
            routes=dict(type="list", elements="dict", default=[]),
            first=dict(type="list", elements="str", default=[]),
            knobs=dict(type="dict", default={}),
            trial=dict(type="str"),
            remote=dict(type="str", default="ops"),
            repo=dict(type="path", required=True),
            commit=dict(type="str", required=True),
            prefix=dict(type="str", default="policies/"),
            remotes=dict(type="dict", default={}),
        ),
        supports_check_mode=True,
    )
    args = module.params
    pfw = module.get_bin_path("pfw", required=True, opt_dirs=["/usr/local/bin"])
    git = module.get_bin_path("git", required=True)

    def named(policy):
        return policy if ":" in policy else "%s:%s%s" % (args["remote"], args["prefix"], policy)

    def run(argv, check=True):
        # PFW_DEPLOY: pfw does not say of each change that the next deploy undoes it.
        rc, out, err = module.run_command([pfw, "--no-color"] + argv, environ_update={"PFW_DEPLOY": "1"})
        if check and rc != 0:
            module.fail_json(msg="pfw %s failed: %s" % (" ".join(argv), (out + err).strip()))
        return rc, out

    try:
        wanted = dict(
            interfaces=args["interfaces"],
            shadow=args["shadow"],
            places={route_spec(route): named(route["policy"]) for route in args["routes"]},
            first=[named(policy) for policy in args["first"]],
            knobs={named(policy): {name: str(value) for name, value in values.items()} for policy, values in args["knobs"].items()},
        )
    except (KeyError, ValueError) as error:
        module.fail_json(msg="A route is not right: %s" % error)
    if args["default"]:
        wanted["places"][DEFAULT] = named(args["default"])

    unplaced = sorted(set(wanted["knobs"]) - set(policies_of(wanted)))
    if unplaced:
        module.fail_json(msg="Knobs are set for a policy that is in no place: %s" % ", ".join(unplaced))

    def observed():
        """The firewall's status, its state as `plan` compares it, and the revision of each policy in place."""
        status = json.loads(run(["--json", "status"])[1])
        # In place: "remote:path@revision". The revision says whether its source changed.
        revisions = {}
        current = dict(interfaces=[i["name"] for i in status["interfaces"]], shadow=bool(status["shadow"]), places={}, first=[], knobs={})
        for entry in status["policies"]:
            policy, _, revision = entry["name"].partition("@")
            revisions[policy] = revision
            if entry["place"] == "first":
                current["first"].append(policy)
            else:
                current["places"][entry["at"]] = policy
            held = {knob["name"]: str(knob["value"]) for knob in entry.get("knobs", []) if knob.get("set")}
            if held:
                current["knobs"][policy] = held
        return status, current, revisions

    status, current, revisions = observed()
    if not status.get("running"):
        module.fail_json(msg="The pfw service is not running on this host: pfw up")
    if status.get("on_trial"):
        module.fail_json(msg="A trial is already pending on this host: pfw confirm or pfw rollback first")

    cache = run(["config", "get", "cache"])[1].strip()

    def source_of(policy):
        """The git directory and commit a policy is wanted from, and its path."""
        remote, _, path = policy.partition(":")
        if remote == args["remote"]:
            return args["repo"], args["commit"], path
        # Pulled, a remote's clone is at its pin. In check mode nothing was
        # pulled, so the pin itself is asked for, which the clone may not have.
        pin = (args["remotes"].get(remote) or {}).get("ref")
        return os.path.join(cache, "remotes", remote, ".git"), (pin if module.check_mode and pin else "HEAD"), path

    changed = set()
    for policy in policies_of(wanted):
        gitdir, commit, path = source_of(policy)
        if policy.partition(":")[0] == args["remote"]:
            if module.run_command([git, "--git-dir", gitdir, "cat-file", "-e", "%s:%s" % (commit, path)])[0] != 0:
                module.fail_json(msg="No policy %s in this repository at %s" % (path, commit[:7]))
        if policy in revisions:
            same = module.run_command([git, "--git-dir", gitdir, "diff", "--quiet", revisions[policy], commit, "--", path])[0]
            if same != 0:
                changed.add(policy)

    commands, on_trial = plan(current, wanted, changed, args["trial"])
    result = dict(
        changed=bool(commands),
        commands=["pfw " + " ".join(command) for command in commands],
        trial=False,
        diff=dict(before=render(current), after=render(dict(wanted, interfaces=wanted["interfaces"] if wanted["interfaces"] is not None else current["interfaces"]))),
    )
    if module.check_mode or not commands:
        module.exit_json(**result)

    done = []

    def carry_out(command):
        rc, out = run(command, check=False)
        if rc != 0:
            # Half a change is not what was asked for: what was done goes back.
            undone = on_trial and json.loads(run(["--json", "status"])[1]).get("on_trial", False)
            if undone:
                run(["rollback"], check=False)
            module.fail_json(
                msg="pfw %s failed%s: %s" % (" ".join(command), ", and the trial was rolled back" if undone else "", out.strip()),
                commands=result["commands"],
                done=done,
            )
        done.append("pfw " + " ".join(command))

    for command in commands:
        carry_out(command)
    # A policy keeps its knobs while it is in no place, where the status does
    # not show them. One put back brings along what was set before.
    for command in plan(observed()[1], wanted, set(), args["trial"])[0]:
        if command[:2] in (["knob", "set"], ["knob", "unset"]):
            carry_out(command)
    result["commands"] = done

    result["trial"] = on_trial
    module.exit_json(**result)


if __name__ == "__main__":
    main()
