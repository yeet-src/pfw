import { assert, assertEquals } from "yeet:assert";

import { Census, TAG, parseFrame } from "#/fw/census.js";

const { test } = yeet;

const COMPOSE = `// @description Resets requests for /compose.
// @cve CVE-2026-0001
// @severity high
nocase;
pattern exact = " /compose ";
filter {
  if (proto != 6) decide pass;
  if (dport != knob("port") ?? 80) decide pass;
  if (scan(payload, 1460) & exact) decide rst("compose", 0);
  decide pass;
}`;
const BOTS = `// @description Resets a crawler.
pattern bot = "GPTBot";
filter {
  if (scan(payload, 1460) & bot) decide drop("bot");
  decide pass;
}`;

// An Ethernet frame of one TCP segment over IPv4.
function frame(src, dport, text) {
  const body = new TextEncoder().encode(text);
  const data = new Uint8Array(14 + 20 + 20 + body.length + 6);
  data.set([2, 0, 0, 0, 0, 1, 2, 0, 0, 0, 0, 2, 0x08, 0x00]);
  const ip = 14;
  data[ip] = 0x45;
  data[ip + 2] = (40 + body.length) >> 8;
  data[ip + 3] = (40 + body.length) & 0xff;
  data[ip + 9] = 6;
  data.set(src.split(".").map(Number), ip + 12);
  data.set([10, 0, 0, 1], ip + 16);
  const tcp = ip + 20;
  data.set([0x9c, 0x40, dport >> 8, dport & 0xff], tcp);
  data[tcp + 12] = 0x50;
  data.set(body, tcp + 20);
  return data;
}

const census = () => {
  const made = new Census();
  made.set([{ name: "ops:http/compose.pfc@abc", source: COMPOSE }, { name: "rules:http/bots.pfc@def", source: BOTS }]);
  return made;
};

test("a copied frame is read as the packet a policy is told of", () => {
  const packet = parseFrame(frame("203.0.113.7", 8080, "GET / HTTP/1.1\r\n\r\n"));
  assertEquals([packet.src, packet.dport, packet.sport, packet.proto, packet.payload], ["203.0.113.7", 8080, 40000, 6, 54]);
  // The padding after the packet is not payload.
  assertEquals(packet.frame.length, 54 + 18);
  assertEquals(parseFrame(new Uint8Array(60)), null);
});

test("each copy is run through every policy, and what one would stop is tallied under it", () => {
  const made = census();
  made.note({ tag: TAG, data: frame("203.0.113.7", 80, "GET /compose HTTP/1.1\r\n\r\n") }, 1000);
  made.note({ tag: TAG, data: frame("203.0.113.7", 8080, "GET /compose HTTP/1.1\r\n\r\n") }, 2000);
  made.note({ tag: TAG, data: frame("198.51.100.2", 80, "GET / HTTP/1.1\r\nUser-Agent: GPTBot\r\n\r\n") }, 3000);
  made.note({ tag: TAG, data: frame("198.51.100.2", 80, "GET / HTTP/1.1\r\n\r\n") }, 4000);
  made.note({ tag: "another", data: frame("198.51.100.2", 80, "GET /compose HTTP/1.1\r\n\r\n") }, 5000);

  const { sampled, policies: [first, second] } = made.report(["ops:http/compose.pfc"]);
  assertEquals(sampled, 4);
  // A policy counts on the port it guards: the same words to 8080 are not its.
  assertEquals([first.name, first.hits, first.sources, first.in_place, first.cves], ["ops:http/compose.pfc@abc", 1, 1, true, ["CVE-2026-0001"]]);
  assertEquals([first.rules, first.ports], [{ compose: 1 }, { 80: 1 }]);
  assertEquals([second.name, second.hits, second.in_place, second.top_sources], ["rules:http/bots.pfc@def", 1, false, [{ source: "198.51.100.2", hits: 1 }]]);
});

test("what the machine sent itself over loopback is not counted", () => {
  const made = census();
  made.note({ tag: TAG, data: frame("127.0.0.1", 80, "GET /compose HTTP/1.1\r\n\r\n") }, 1000);
  const { sampled, policies } = made.report();
  assertEquals([sampled, policies[0].hits], [0, 0]);
});

test("the same copy twice in a row is one packet", () => {
  const made = census();
  const copy = frame("203.0.113.7", 80, "GET /compose HTTP/1.1\r\n\r\n");
  for (const data of [copy, copy.slice(), frame("203.0.113.7", 80, "GET /compose HTTP/1.1\r\nA: b\r\n\r\n"), copy]) made.note({ tag: TAG, data }, 1000);
  assertEquals(made.report().sampled, 3);
});

test("copies past a second's budget are counted as skipped, and off is off", () => {
  const made = census();
  for (let i = 0; i < 100; i++) made.note({ tag: TAG, data: frame("203.0.113.7", 80, `GET /${i} HTTP/1.1\r\n\r\n`) }, 1000);
  const { sampled, skipped } = made.report();
  assertEquals([sampled, skipped], [40, 60]);

  made.set([]);
  assertEquals(made.on, false);
  assertEquals(made.set([{ name: "bad.pfc", source: "filter {" }]).refused, ["bad.pfc"]);
});

test("the caller's mark for a set of policies is kept, and gone with the set", () => {
  const made = new Census();
  made.set([{ name: "ops:http/compose.pfc@abc", source: COMPOSE }], "9f2c");
  assertEquals([made.mark, made.report().mark], ["9f2c", "9f2c"]);
  made.set([]);
  assertEquals(made.mark, null);
});
