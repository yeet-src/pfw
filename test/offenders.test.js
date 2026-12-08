import { assertEquals } from "yeet:assert";

import { Offenders } from "#/fw/offenders.js";

const { test } = yeet;

const event = (src, more = {}) => ({ src, verdict: "rst", rule: "compose", dport: 80, ...more });

test("a source is listed with what it was stopped for, the most recent first", () => {
  const offenders = new Offenders();
  offenders.note(event("203.0.113.7"), { at: 1000 });
  offenders.note(event("198.51.100.2", { verdict: "drop", rule: "scanner", dport: 22 }), { at: 2000 });
  offenders.note(event("203.0.113.7", { dport: 8080 }), { at: 3000 });

  const [first, second] = offenders.list();
  assertEquals([first.source, first.events, first.first, first.last], ["203.0.113.7", 2, 1000, 3000]);
  assertEquals([first.verdicts, first.rules, first.ports], [{ rst: 2 }, { compose: 2 }, { 80: 1, 8080: 1 }]);
  assertEquals([second.source, second.verdicts], ["198.51.100.2", { drop: 1 }]);
});

test("a packet that passed is no offence, and one in shadow mode is counted as would", () => {
  const offenders = new Offenders();
  offenders.note(event("203.0.113.7", { verdict: "pass" }));
  assertEquals(offenders.list(), []);
  offenders.note(event("203.0.113.7"), { would: true });
  assertEquals(offenders.list()[0].would, 1);
});

test("the source heard from longest ago makes room for a new one", () => {
  const offenders = new Offenders(2);
  offenders.note(event("192.0.2.1"), { at: 1 });
  offenders.note(event("192.0.2.2"), { at: 2 });
  offenders.note(event("192.0.2.1"), { at: 3 });
  offenders.note(event("192.0.2.3"), { at: 4 });
  assertEquals(offenders.list().map((o) => o.source), ["192.0.2.3", "192.0.2.1"]);
});
