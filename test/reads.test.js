import { assert, assertEquals } from "yeet:assert";

import { commands } from "#/ctl/commands.js";
import { READS, viewable } from "#/ctl/reads.js";

const { test } = yeet;

const refused = (verb) => {
  try {
    viewable({ verb });
    return false;
  } catch (error) {
    return /immutable mode/i.test(error.message);
  }
};

test("the immutable route answers what looks, and refuses what changes", () => {
  for (const verb of ["status", "metrics", "interfaces", "offenders", "census", "knobs", "check"]) assertEquals(refused(verb), false, verb);
  // `saved` looks, and hands over the whole state: that is the pfw command's alone.
  for (const verb of ["apply", "clear", "shadow", "enforce", "attach", "detach", "knob-set", "knob-unset", "confirm", "rollback", "census-on", "census-off", "saved", "", "nonsense"]) {
    assert(refused(verb), verb);
  }
});

test("a command is refused there unless it is named a read", () => {
  for (const verb of READS) assert(Object.hasOwn(commands, verb), verb);
  for (const verb of Object.keys(commands)) assertEquals(refused(verb), !READS.has(verb) || verb === "saved", verb);
});
