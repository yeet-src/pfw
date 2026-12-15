import { assert, assertEquals } from "yeet:assert";

import { commands } from "#/ctl/commands.js";
import { palette } from "#/ctl/render/palette.js";
import { status } from "#/ctl/render/status.js";
import { Firewall } from "#/fw/firewall.js";
import { DEFAULT, parsePlace } from "#/fw/place.js";
import { Policy } from "#/fw/policy.js";
import { SavedState } from "#/fw/saved.js";
import { MISSING, pause } from "#/fw/waiting.js";

const { test } = yeet;

const PASS = "filter { decide pass; }";
const ETH0 = { name: "eth0", index: 2 };
const ETH1 = { name: "eth1", index: 3 };
const policy = (file) => new Policy(`rules:${file}.pfc@a1b2c3d`, PASS);

/* A kernel that refuses pfw on the interfaces in `refuses`, by index, and
 * counts what is attached: `on` is the hooks held, one for each running VM.
 */
function kernel(...refuses) {
  const host = { refuses: new Set(refuses), on: new Set(), routed: [], starts: 0 };
  host.makeVm = ({ iface }) => ({
    onVerdict() {},
    onSample() {},
    async start() {
      host.starts++;
      if (iface.some((i) => host.refuses.has(i))) throw new Error("BPF launch failed: BPF launch failed: Invalid argument");
      if (iface.some((i) => host.on.has(i))) throw new Error("busy");
      iface.forEach((i) => host.on.add(i));
    },
    async stop() {
      iface.forEach((i) => host.on.delete(i));
    },
    async setShadow() {},
    async apply() {},
    async clear() {},
    async route(match) {
      host.routed.push(match);
    },
    async unroute() {},
    async stats() {
      return { shadow: false, rules: {} };
    },
  });
  return host;
}

async function up(host, interfaces, options = {}) {
  const fw = new Firewall({ interfaces: interfaces.map((i) => ({ ...i })), object: "", base: "", makeVm: host.makeVm, ...options });
  await fw.start({ patient: true });
  return fw;
}

const names = (list) => list.map((i) => i.name);
const saved = (fw) => JSON.parse(new SavedState("/x").moduleOf(fw).replace(/^export default /, "").replace(/;\n$/, ""));

test("one that has never run fails to start on an interface that refuses it", async () => {
  const host = kernel(2);
  const fw = new Firewall({ interfaces: [ETH0], object: "", base: "", makeVm: host.makeVm });
  let failed = null;
  await fw.start().catch((error) => (failed = error));
  assert(failed?.message.includes("Invalid argument"));
});

test("one that has run before comes up, says what is not protected, and keeps it for a restart", async () => {
  const fw = await up(kernel(2), [ETH0]);
  await fw.enforce(policy("waf"));

  const report = await fw.report();
  assertEquals(report.running, true);
  assertEquals(report.interfaces, []);
  assertEquals(report.waiting, [{ ...ETH0, reason: "Invalid argument" }]);
  assertEquals(saved(fw).interfaces, ["eth0"]);

  const text = status(report, palette(false));
  assert(text.includes("  waiting  eth0 is not protected, trying again: Invalid argument"), text);
});

test("the interfaces that are taken are filtered while another is waited for", async () => {
  const host = kernel(3);
  const fw = await up(host, [ETH0, ETH1]);
  assertEquals(names(fw.interfaces), ["eth0"]);
  assertEquals(names(fw.waiting.interfaces), ["eth1"]);
  assertEquals([...host.on], [2]);
  assertEquals(saved(fw).interfaces, ["eth0", "eth1"]);
});

test("finding the one refused loads the engine no more than it must, wherever it is among them", async () => {
  const ETH2 = { name: "eth2", index: 4 };
  for (const [refused, starts] of [[[4], 4], [[3], 5], [[2], 5], [[2, 3], 4], [[2, 3, 4], 4]]) {
    const host = kernel(...refused);
    const fw = await up(host, [ETH0, ETH1, ETH2]);
    const taken = [2, 3, 4].filter((i) => !refused.includes(i));
    assertEquals([...host.on], taken);
    assertEquals(fw.interfaces.map((i) => i.index), taken);
    assertEquals(fw.waiting.interfaces.map((i) => i.index), refused);
    assertEquals(host.starts, starts, `refusing ${refused}`);
  }

  const two = kernel(3);
  await up(two, [ETH0, ETH1]);
  assertEquals(two.starts, 2);
});

test("a try that is refused leaves the ones attached alone, and one that is taken attaches with the policies", async () => {
  const host = kernel(3);
  const fw = await up(host, [ETH0, ETH1]);
  await fw.enforce(policy("waf"));

  const starts = host.starts;
  assertEquals(await fw.retry([ETH0, ETH1]), []);
  assertEquals(host.starts, starts + 1);
  assertEquals([...host.on], [2]);

  host.refuses.clear();
  assertEquals(names(await fw.retry([ETH0, ETH1])), ["eth1"]);
  assertEquals(names(fw.interfaces), ["eth0", "eth1"]);
  assertEquals(fw.waiting.any, false);
  assertEquals([...host.on], [2, 3]);
  assertEquals(fw.policy.key, "rules:waf.pfc");
});

test("a missing interface is not tried until the host has it, and its route goes in with its index then", async () => {
  const host = kernel();
  const fw = await up(host, [ETH0], { missing: ["eth1"] });
  assertEquals(fw.waiting.report(), [{ name: "eth1", index: null, reason: MISSING }]);

  await fw.enforce(policy("api"), parsePlace("tcp/8443,if=eth1", fw.wanted));
  assertEquals(host.routed, []);
  assertEquals(saved(fw).routes.map((r) => r.at), ["tcp/8443,if=eth1"]);

  const starts = host.starts;
  await fw.retry([ETH0]);
  assertEquals(host.starts, starts);

  await fw.retry([ETH0, { name: "eth1", index: 9 }]);
  assertEquals(names(fw.interfaces), ["eth0", "eth1"]);
  assertEquals(host.routed, [{ iface: 9, proto: 6, dport: 8443 }]);
});

test("detach lets go of one that is waited for, and leaves the others attached", async () => {
  const host = kernel(3);
  const fw = await up(host, [ETH0, ETH1]);
  const starts = host.starts;
  await commands.detach(fw, { rest: "eth1" });
  assertEquals(fw.waiting.any, false);
  assertEquals(names(fw.interfaces), ["eth0"]);
  assertEquals(host.starts, starts);
  assertEquals(saved(fw).interfaces, ["eth0"]);
});

test("attaching by hand to one that is waited for takes it off the list, route and all", async () => {
  const host = kernel(2);
  const fw = await up(host, [ETH0]);
  await fw.enforce(policy("waf"), DEFAULT);
  await fw.enforce(policy("api"), parsePlace("tcp/8443,if=eth0", fw.wanted));
  host.refuses.clear();
  await fw.attach([{ name: "eth0", index: 7 }]);
  assertEquals(fw.waiting.any, false);
  assertEquals(host.routed, [{ iface: 7, proto: 6, dport: 8443 }]);
});

test("tries come soon at first, then never more than five minutes apart", () => {
  assertEquals([0, 1, 2].map(pause), [5_000, 10_000, 20_000]);
  assertEquals(pause(50), 300_000);
});
