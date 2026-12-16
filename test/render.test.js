import { assert, assertEquals } from "yeet:assert";

import { catalog } from "#/ctl/render/catalog.js";
import { count, duration } from "#/ctl/render/format.js";
import { render } from "#/ctl/render/index.js";
import { palette } from "#/ctl/render/palette.js";
import { status } from "#/ctl/render/status.js";

const { test } = yeet;

const NOW = 1_700_000_000_000;
const plain = palette(false);

const WAF = { at: "default", place: "default", name: "acme:edge/waf.pfc@a1b2c3d", bytes: 120, rules: ["-", "sqli"], applied_at: NOW - 7_200_000, knobs: [{ name: "port", kind: "number", default: 80n, value: 8080n, set: true }, { name: "enforce", kind: "number", default: 1n, value: 1n, set: false }] };

const REPORT = {
  running: true,
  started_at: NOW - 3 * 86_400_000 - 4 * 3_600_000,
  interfaces: [{ name: "eth0", index: 2 }],
  policy: WAF,
  policies: [WAF],
  shadow: false,
  counters: { seen: 1_234_567n, passed: 1_190_000n, dropped: 312n, rsts: 4100n, bans: 0n, faults: 0n },
  rules: { "-": 9n, sqli: 3900n, crawler: 212n },
};

test("counts and durations read as a person writes them", () => {
  assertEquals(count(312n), "312");
  assertEquals(count(4100n), "4.1k");
  assertEquals(count(1_234_567n), "1.23M");
  assertEquals(duration(41_000), "41s");
  assertEquals(duration(3 * 86_400_000 + 4 * 3_600_000 + 5), "3d 4h");
});

test("status shows the policy, the verdicts and the busiest rules first", () => {
  const text = status(REPORT, plain, NOW);

  assert(text.includes("● pfw  up 3d 4h   on eth0"));
  assert(text.includes("acme:edge/waf.pfc @ a1b2c3d   enforcing   applied 2h ago"));
  assert(text.includes("1.23M seen   pass 1.19M   drop 312   rst 4.1k   ban 0"));
  assert(text.includes("  knobs    port 8080\n"));
  assert(text.includes("sqli 3.9k   crawler 212"));
  assert(!text.includes("- 9"));
});

test("status without a policy says everything passes", () => {
  const text = status({ ...REPORT, policy: null, policies: [], rules: {} }, plain, NOW);

  assert(text.includes("none: passing everything"));
  assert(!text.includes("rules"));
});

test("status lists every policy in place: the default, the chain run first, the routes", () => {
  const first = { ...WAF, at: "first", place: "first", name: "acme:net/flood.pfc@a1b2c3d", knobs: [] };
  const route = { ...WAF, at: "10.1.0.0/16 tcp/22 on eth0", place: "route", name: "acme:ssh.pfc@a1b2c3d", knobs: [] };
  const programs = [
    { at: "default", rules: { "-": 9n, sqli: 30n }, enforced_rules: {}, timing: {} },
    { at: "first", rules: { flood: 7n }, enforced_rules: {}, timing: {} },
    { at: route.at, rules: { sqli: 2n }, enforced_rules: {}, timing: {} },
  ];
  const text = status({ ...REPORT, policies: [WAF, first, route], programs }, plain, NOW);

  assert(text.includes("  policy   acme:edge/waf.pfc @ a1b2c3d   enforcing   applied 2h ago\n"), text);
  assert(text.includes("  first    acme:net/flood.pfc @ a1b2c3d   enforcing   applied 2h ago\n"), text);
  assert(text.includes("  route    10.1.0.0/16 tcp/22 on eth0  acme:ssh.pfc @ a1b2c3d   enforcing   applied 2h ago\n"), text);
  // Two policies may name a rule alike, so each rule says whose it is.
  assert(text.includes("sqli (default) 30   flood (first) 7   sqli (10.1.0.0/16 tcp/22 on eth0) 2"), text);
});

test("status with routes and no default says what the rest of the packets do", () => {
  const route = { ...WAF, at: "tcp/8443", place: "route" };
  const text = status({ ...REPORT, policy: null, policies: [route], rules: {} }, plain, NOW);

  assert(text.includes("  policy   none by default: what no route claims passes\n  route    tcp/8443  acme:edge/waf.pfc"), text);
});

test("plain text carries no escapes and tty text carries no dim", () => {
  const result = { view: "status", ok: true, data: REPORT, notice: "applied x" };

  assert(!render(result, "plain").includes("\x1b"));
  const colored = render(result, "tty");
  assert(colored.includes("\x1b[1;38;5;46m"));
  assert(!/\x1b\[(?:\d+;)*2m/.test(colored));
});

test("the catalog numbers policies and marks the active one and the broken ones", () => {
  const text = catalog({
    active: "acme:edge/waf.pfc@a1b2c3d",
    entries: [
      { name: "acme:edge/bots.pfc@a1b2c3d", ok: true, rules: ["-", "bot"], errors: [] },
      { name: "acme:edge/waf.pfc@a1b2c3d", ok: true, rules: ["-"], errors: [] },
      { name: "acme:broken.pfc@a1b2c3d", ok: false, rules: [], errors: [{ line: 3, text: "nope" }] },
    ],
  }, plain).split("\n");

  assertEquals(text, [
    "edge",
    "  1 ✔ acme:edge/bots.pfc  2 rules",
    "▸ 2 ✔ acme:edge/waf.pfc   1 rule   active",
    "",
    "  3 ✘ acme:broken.pfc     line 3: nope",
  ]);
});

test("a catalog that was not compiled shows no ticks and no rule counts, and says so", () => {
  const meta = { description: "Resets crawlers.", cves: [], severity: null, patches: null, tags: ["http"], knobs: { port: "The port to guard." } };
  const text = catalog({
    active: "acme:edge/waf.pfc@a1b2c3d",
    checked: false,
    entries: [
      { name: "acme:edge/bots.pfc@a1b2c3d", ok: true, checked: false, rules: [], errors: [], meta, knobs: [{ name: "port", about: "The port to guard.", set: false, unread: true }] },
      { name: "acme:edge/waf.pfc@a1b2c3d", ok: true, checked: false, rules: [], errors: [] },
    ],
  }, plain).split("\n");

  assert(/^  1   acme:edge\/bots\.pfc\s*$/.test(text[1]), text[1]);
  assert(text[2].trim() === "Resets crawlers.", text[2]);
  assert(text.some((line) => /knob\s+port\s+The port to guard\./.test(line)), text.join("\n"));
  assert(/^▸ 2   acme:edge\/waf\.pfc\s+active$/.test(text.find((line) => line.startsWith("▸"))), text.join("\n"));
  assert(text.at(-1).startsWith("not compiled: pfw ls --check"));
  assert(!text.join("\n").includes("✔"));
});

test("the catalog says when the active policy is from another revision", () => {
  const text = catalog({
    active: "acme:waf.pfc@old1234",
    entries: [{ name: "acme:waf.pfc@new5678", ok: true, rules: [], errors: [] }],
  }, plain);

  assert(text.includes("active at old1234, this is new5678"));
});

test("interfaces say which is attached, what each is, and which to attach to", async () => {
  const { interfaces } = await import("#/ctl/render/interfaces.js");
  const text = interfaces({
    available: [
      { name: "lo", index: 1, up: true, loopback: true, addresses: ["127.0.0.1/8"] },
      { name: "eth0", index: 2, up: true, loopback: false, addresses: ["10.0.0.5/24"] },
      { name: "eth1", index: 3, up: true, loopback: false, addresses: [] },
      { name: "docker0", index: 4, up: false, loopback: false, addresses: ["172.17.0.1/16"] },
    ],
    attached: ["lo"],
    defaults: ["eth0"],
    busy: ["eth1"],
  }, plain).split("\n");

  assertEquals(text, [
    "▸  lo       up    127.0.0.1/8    attached  loopback: this machine talking to itself",
    "   eth0     up    10.0.0.5/24              default route: traffic from the network arrives here",
    "   eth1     up                             another XDP program is on it: pfw cannot attach here",
    "   docker0  down  172.17.0.1/16            down: nothing arrives here",
    "",
    "to filter traffic from the network: pfw attach eth0",
  ]);
});

test("interfaces give no hint once the one that matters is attached", async () => {
  const { interfaces } = await import("#/ctl/render/interfaces.js");
  const text = interfaces({
    available: [{ name: "eth0", index: 2, up: true, loopback: false, addresses: ["10.0.0.5/24"] }],
    attached: ["eth0"],
    defaults: ["eth0"],
  }, plain);

  assertEquals(text, "▸  eth0  up  10.0.0.5/24  attached  default route: traffic from the network arrives here");
});

test("status attached to nothing says nothing is filtered", () => {
  const text = status({ ...REPORT, interfaces: [] }, plain, NOW);

  assert(text.includes("on no interface: nothing is filtered"));
  assert(text.includes("held: no interface to enforce on"));
});

test("a filtered catalog keeps the numbers of the whole list, and says how many", () => {
  const text = catalog({
    active: null,
    total: 200,
    filtered: true,
    entries: [{ number: 137, name: "old:a.pfc@1234567", ok: true, rules: [], errors: [] }],
  }, plain).split("\n");

  assertEquals(text, ["  137 ✔ old:a.pfc  0 rules", "", "1 of 200 policies"]);
});

test("a catalog nothing matches says so, and how many there were", () => {
  assertEquals(catalog({ active: null, total: 10, filtered: true, entries: [] }, plain), "none of the 10 policies match");
});

test("metrics lay the verdicts, rules and decision times out in columns", async () => {
  const { metrics } = await import("#/ctl/render/metrics.js");
  const text = metrics({
    attached: true,
    stats: {
      shadow: false,
      seen: 1000n, passed: 900n, dropped: 100n, rsts: 0n, bans: 0n,
      scanned_bytes: 4096n, faults: 0n, flows_created: 12n, decide_ns: 400_000n,
      rules: { "-": 900n, sqli: 100n },
      timing: { "-": { runs: 900n, ns: 90_000n }, sqli: { runs: 100n, ns: 310_000n } },
      decide_hist: { bounds: [100, 1000], counts: [900n, 0n, 100n] },
    },
  }, plain).split("\n");

  assertEquals(text[0], "packets  1k seen");
  assertEquals(text[1], `  pass  900  90.0%  ${"█".repeat(21)}▋`);
  assertEquals(text[2], "  drop  100  10.0%  ██▍");
  assert(text.includes("  sqli  100  3.1µs  ████████████████████████"));
  assert(text.includes("  packets that matched no rule took 100ns each to pass"));
  assert(!text.some((line) => line.includes("(no rule)")));
  assert(text.includes("decision time  mean 400ns over 1k   p50 < 100ns  p90 < 100ns  p99 ≥ 1µs"));
  assert(text.includes("  < 100ns  900  90.0%  ████████████████████████"));
  assert(text.includes("  ≥ 1µs    100  10.0%  ██▋"));
  assert(text.includes("  scanned bytes  4KiB"));
  assert(!text.some((line) => line.includes("faults")));
});

test("metrics with no interface say nothing is counted", async () => {
  const { metrics } = await import("#/ctl/render/metrics.js");

  assertEquals(metrics({ attached: false, stats: { shadow: false, rules: {} } }, plain), "attached to no interface: nothing is counted");
});

test("the catalog puts what a policy says about itself under its row", () => {
  const text = catalog({
    active: null,
    entries: [
      {
        name: "rules:http/log4shell.pfc@a1b2c3d", ok: true, rules: ["-", "jndi"], errors: [],
        meta: { description: "Resets JNDI lookups.", patches: "Apache Log4j 2.x", severity: "critical", cves: ["CVE-2021-44228"], tags: ["http", "rce"] },
        knobs: [
          { name: "port", kind: "number", default: 80n, value: 8080n, set: true, about: "The port to guard." },
          { name: "enforce", kind: "number", default: 1n, value: 1n, set: false, about: "1 to reset, 0 to count." },
        ],
      },
      { name: "rules:pass.pfc@a1b2c3d", ok: true, rules: ["-"], errors: [], meta: { description: null, patches: null, severity: null, cves: [], tags: [] } },
    ],
  }, plain).split("\n");

  assertEquals(text, [
    "http",
    "  1 ✔ rules:http/log4shell.pfc  2 rules",
    "      Resets JNDI lookups.",
    "      CVE-2021-44228  critical  patches Apache Log4j 2.x  #http  #rce",
    "      knob  port     8080  set  The port to guard.",
    "      knob  enforce  1          1 to reset, 0 to count.",
    "",
    "  2 ✔ rules:pass.pfc            1 rule",
  ]);
});

test("tags are all one blue", () => {
  assertEquals(palette(true).tag("#http"), "\x1b[1;38;5;39m#http\x1b[0m");
  assertEquals(palette(false).tag("#http"), "#http");
});

test("shadow mode is said on the first line, with what would have been blocked", () => {
  const text = status({ ...REPORT, shadow: true, shadowed: 329n }, plain, NOW);

  assert(text.includes("on eth0   shadow mode: nothing is blocked"));
  assert(text.includes("shadow mode   applied"));
  assert(text.includes("ban 0   would block 329"));
});

test("a ban is said beside the verdicts: its packet is one of the drops", () => {
  const text = status({ ...REPORT, counters: { ...REPORT.counters, dropped: 12n, rsts: 96n, bans: 3n } }, plain, NOW);
  assert(text.includes("drop 12   rst 96   ban 3"));
});
