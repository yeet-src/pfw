"""python3 -m unittest discover -s tests"""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "module_utils"))

from pfw_plan import place_flags, plan, route_spec  # noqa: E402

A, B, C = "ops:policies/a.pfc", "ops:policies/b.pfc", "ops:policies/c.pfc"


def state(**over):
    base = dict(interfaces=["eth0"], shadow=False, places={}, first=[], knobs={})
    base.update(over)
    return base


class RouteTest(unittest.TestCase):
    def test_a_route_is_named_as_pfw_names_it(self):
        self.assertEqual(route_spec({"port": 8443}), "tcp/8443")
        self.assertEqual(route_spec({"port": "UDP/53"}), "udp/53")
        self.assertEqual(route_spec({"proto": "udp"}), "udp")
        self.assertEqual(route_spec({"dst": "10.1.2.3/16", "port": 22, "iface": "eth0"}), "10.1.0.0/16,tcp/22,if=eth0")
        self.assertEqual(route_spec({"dst": "10.1.2.3"}), "10.1.2.3/32")

    def test_a_route_that_names_nothing_is_refused(self):
        with self.assertRaises(ValueError):
            route_spec({"policy": "a.pfc"})

    def test_a_spec_goes_back_to_flags(self):
        self.assertEqual(place_flags("default"), ["--default"])
        self.assertEqual(place_flags("10.1.0.0/16,tcp/22,if=eth0"), ["--dst", "10.1.0.0/16", "--port", "tcp/22", "--iface", "eth0"])
        self.assertEqual(place_flags("udp"), ["--proto", "udp"])


class PlanTest(unittest.TestCase):
    def test_nothing_to_do_is_no_commands_and_no_trial(self):
        same = state(places={"default": A}, knobs={A: {"port": "80"}})
        self.assertEqual(plan(same, same, trial="10m"), ([], False))

    def test_a_change_while_enforcing_opens_the_trial_first(self):
        commands, trial = plan(state(places={"default": A}), state(places={"default": B}), trial="10m")
        self.assertEqual(commands, [["enforce", "--confirm", "10m"], ["apply", B, "--default"]])
        self.assertTrue(trial)

    def test_going_from_shadow_to_enforce_enforces_last(self):
        commands, trial = plan(state(shadow=True), state(places={"default": A}), trial="5m")
        self.assertEqual(commands, [["apply", A, "--default"], ["enforce", "--confirm", "5m"]])
        self.assertTrue(trial)

    def test_a_rehearsal_needs_no_trial(self):
        commands, trial = plan(state(), state(shadow=True, places={"default": A}), trial="10m")
        self.assertEqual(commands, [["shadow"], ["apply", A, "--default"]])
        self.assertFalse(trial)

    def test_what_is_not_wanted_is_cleared(self):
        current = state(places={"default": A, "tcp/8443": B})
        commands, _ = plan(current, state(places={"tcp/8443": B}))
        self.assertEqual(commands, [["clear", "--default"]])

    def test_a_policy_whose_source_changed_is_applied_again(self):
        same = state(places={"default": A, "tcp/8443": B}, first=[C])
        commands, _ = plan(same, same, changed={B, C})
        self.assertEqual(commands, [["apply", B, "--port", "tcp/8443"], ["apply", C, "--first"]])

    def test_a_chain_in_another_order_is_built_again(self):
        commands, _ = plan(state(first=[A, B]), state(first=[B, A]))
        self.assertEqual(commands, [["clear", "--first"], ["apply", B, "--first"], ["apply", A, "--first"]])

    def test_knobs_are_set_before_the_policy_and_unset_when_dropped(self):
        current = state(places={"default": A}, knobs={A: {"port": "80", "old": "1"}})
        wanted = state(places={"default": A, "udp/53": B}, knobs={A: {"port": "443"}, B: {"limit": 5}})
        commands, _ = plan(current, wanted)
        self.assertEqual(commands, [
            ["knob", "set", A, "port", "443"],
            ["knob", "set", B, "limit", "5"],
            ["apply", B, "--port", "udp/53"],
            ["knob", "unset", A, "old"],
        ])

    def test_interfaces_are_attached_first_and_let_go_of_last(self):
        commands, _ = plan(state(interfaces=["lo"]), state(interfaces=["eth0"], places={"default": A}))
        self.assertEqual(commands, [["attach", "eth0"], ["apply", A, "--default"], ["detach", "lo"]])

    def test_interfaces_left_alone_when_not_said(self):
        self.assertEqual(plan(state(interfaces=["lo"]), state(interfaces=None)), ([], False))


if __name__ == "__main__":
    unittest.main()
