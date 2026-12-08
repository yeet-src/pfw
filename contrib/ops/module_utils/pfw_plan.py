"""What it takes to move a pfw firewall from the state it is in to the one
wanted: the `pfw` commands, in order. Pure, so it is tested without a
firewall (tests/test_plan.py).

A state is a dict:

    interfaces  the names it is attached to, or None for "leave them alone"
    shadow      True when it only rehearses
    places      {spec: policy}: "default" and the routes, a route's spec as
                pfw prints it ("tcp/8443", "10.1.0.0/16,udp/53,if=eth0")
    first       the policies that run first, in order
    knobs       {policy: {name: value}}: the knobs that are set

A policy is named without its revision: "ops:policies/http/scrapers.pfc".
"""
import ipaddress

DEFAULT = "default"


def route_spec(route):
    """A route as written in the inventory, as the spec pfw knows it by."""
    parts = []
    if route.get("dst"):
        parts.append(str(ipaddress.ip_network(str(route["dst"]), strict=False)))
    if route.get("port"):
        port = str(route["port"]).lower()
        parts.append(port if "/" in port else "tcp/" + port)
    elif route.get("proto"):
        parts.append(str(route["proto"]).lower())
    if route.get("iface"):
        parts.append("if=" + route["iface"])
    if not parts:
        raise ValueError("A route names a port, a protocol, a destination or an interface: %r names none" % (route,))
    return ",".join(parts)


def place_flags(spec):
    """The flags that name a place to `pfw apply` and `pfw clear`."""
    if spec == DEFAULT:
        return ["--default"]
    flags = []
    for word in spec.split(","):
        if word.startswith("if="):
            flags += ["--iface", word[3:]]
        elif "." in word or ":" in word:
            flags += ["--dst", word]
        elif "/" in word:
            flags += ["--port", word]
        else:
            flags += ["--proto", word]
    return flags


def policies_of(state):
    """Every policy a state has in place, once each, in a steady order."""
    seen = []
    for policy in list(state["places"].values()) + list(state["first"]):
        if policy not in seen:
            seen.append(policy)
    return seen


def plan(current, wanted, changed=(), trial=None):
    """The commands, each a list of arguments to `pfw`, and whether they
    leave a trial pending for `pfw confirm`.

    `changed` holds the policies in place whose source differs from the one
    wanted. `trial` is a span such as "10m", or None for no trial.
    """
    changed = set(changed)
    body = []

    if wanted["interfaces"] is not None:
        missing = [i for i in wanted["interfaces"] if i not in current["interfaces"]]
        extra = [i for i in current["interfaces"] if i not in wanted["interfaces"]]
    else:
        missing, extra = [], []
    if missing:
        body.append(["attach", ",".join(missing)])

    # Before the policy that reads them is applied, so it starts with them.
    for policy in policies_of(wanted):
        have = current["knobs"].get(policy, {})
        for name, value in sorted(wanted["knobs"].get(policy, {}).items()):
            if str(have.get(name)) != str(value):
                body.append(["knob", "set", policy, name, str(value)])

    for spec, policy in sorted(wanted["places"].items(), key=lambda item: (item[0] != DEFAULT, item[0])):
        if current["places"].get(spec) != policy or policy in changed:
            body.append(["apply", policy] + place_flags(spec))

    # A chain is changed in place only when it holds the same policies in
    # the same order: pfw has no way to reorder or to take one out.
    if list(current["first"]) == list(wanted["first"]):
        body += [["apply", policy, "--first"] for policy in wanted["first"] if policy in changed]
    else:
        if current["first"]:
            body.append(["clear", "--first"])
        body += [["apply", policy, "--first"] for policy in wanted["first"]]

    for spec in sorted(current["places"]):
        if spec not in wanted["places"]:
            body.append(["clear"] + place_flags(spec))

    for policy in policies_of(wanted):
        for name in sorted(current["knobs"].get(policy, {})):
            if name not in wanted["knobs"].get(policy, {}):
                body.append(["knob", "unset", policy, name])

    if extra:
        body.append(["detach", ",".join(extra)])

    if wanted["shadow"]:
        # Rehearsing blocks nothing, so there is nothing for a trial to undo.
        return ([] if current["shadow"] else [["shadow"]]) + body, False

    confirm = ["--confirm", trial] if trial else []
    if current["shadow"]:
        # Changed while still rehearsing, then enforced as the last step.
        return body + [["enforce"] + confirm], bool(trial)
    if body and trial:
        # Already enforcing: this opens the trial and changes nothing else.
        return [["enforce"] + confirm] + body, True
    return body, False


def render(state):
    """A state as text, for a diff a person reads."""
    lines = ["mode: " + ("shadow" if state["shadow"] else "enforce")]
    if state["interfaces"] is not None:
        lines.append("interfaces: " + ", ".join(sorted(state["interfaces"])))
    lines.append("default: " + str(state["places"].get(DEFAULT, "none")))
    for at, policy in enumerate(state["first"], 1):
        lines.append("first %d: %s" % (at, policy))
    for spec in sorted(s for s in state["places"] if s != DEFAULT):
        lines.append("route %s: %s" % (spec, state["places"][spec]))
    for policy in sorted(state["knobs"]):
        for name in sorted(state["knobs"][policy]):
            lines.append("knob %s %s: %s" % (policy, name, state["knobs"][policy][name]))
    return "\n".join(lines) + "\n"
