/* Which attacks are arriving, by the policies that would stop them. The
 * kernel runs one stream-reading policy on a packet, so the catalog cannot
 * all be run there to see. Instead a tap policy (contrib/ops/policies/census/tap.pfc)
 * copies some packets to the service with `sample(n, "census")`, and each
 * copy is run here through every policy the census was given, in pfw-core's
 * reference interpreter: the same programs, off the packet path, deciding
 * nothing. What a policy would have stopped is tallied under its name.
 *
 * A policy is run as it would be if applied as it stands: its knobs hold
 * their defaults, so one that guards port 80 counts requests to port 80 and
 * nothing else. (It once followed the packet's port instead, and then every
 * policy matched its own source text going by on the control page's port.)
 * Packets this machine sent itself over loopback are not counted at all.
 *
 * It is an estimate from below. A copy is one packet, so a signature split
 * across two is missed where the kernel's reassembly would find it; state a
 * policy keeps between packets is not carried; and copies past the budget
 * of a second are counted as skipped and not run.
 */
import { Program, compile } from "pfw-core";

import { parseMeta } from "#/fw/meta.js";
import { keyOf } from "#/fw/name.js";

export const TAG = "census";
// Copies run in one second, at a few milliseconds each for a catalog of thirty.
const BUDGET = 40;
// The sources kept for one policy.
const SOURCES = 256;

const STOPS = new Set(["drop", "rst", "ban"]);

const v4 = (b, at) => `${b[at]}.${b[at + 1]}.${b[at + 2]}.${b[at + 3]}`;
const v6 = (b, at) => Array.from({ length: 8 }, (_, i) => ((b[at + 2 * i] << 8) | b[at + 2 * i + 1]).toString(16)).join(":");

/* A copied frame as what a policy is told of a packet: its addresses and
 * ports, and where the payload begins. Null for what is not TCP over IP.
 * A tunnel's frame has no Ethernet header: it begins at the IP one.
 */
export function parseFrame(data) {
  let at = 0;
  const type = (data[12] << 8) | data[13];
  if (type === 0x0800 || type === 0x86dd) at = 14;
  else if (type === 0x8100) at = 18;
  else if (data[0] >> 4 !== 4 && data[0] >> 4 !== 6) return null;

  let proto, src, end, next;
  if (data[at] >> 4 === 4) {
    proto = data[at + 9];
    src = v4(data, at + 12);
    end = at + ((data[at + 2] << 8) | data[at + 3]);
    next = at + (data[at] & 0x0f) * 4;
  } else if (data[at] >> 4 === 6) {
    proto = data[at + 6];
    src = v6(data, at + 8);
    end = at + 40 + ((data[at + 4] << 8) | data[at + 5]);
    next = at + 40;
  } else return null;

  if (proto !== 6 || next + 20 > data.length) return null;
  const payload = next + (data[next + 12] >> 4) * 4;
  // The frame may be padded past the packet, or cut short by the copy.
  const frame = data.subarray(0, Math.min(end, data.length));
  if (payload >= frame.length) return null;
  return { frame, payload, proto, src, family: data[at] >> 4, sport: (data[next] << 8) | data[next + 1], dport: (data[next + 2] << 8) | data[next + 3] };
}

export class Census {
  // name -> { name, key, program, meta, portKnob, tally }
  #policies = new Map();
  #sources = [];
  #since = null;
  #sampled = 0;
  #skipped = 0;
  #second = 0;
  #spent = 0;
  #last = null;
  #mark = null;

  /* The policies to run the copies through, as `{ name, source }`. One that
   * does not compile is left out and named in the result. `mark` is the
   * caller's own word for this set, kept and said back: a deploy gives a
   * digest of what it sent, and sends again only when that has changed.
   */
  set(sources, mark = null) {
    this.#mark = sources.length > 0 ? mark : null;
    this.#policies.clear();
    this.#sources = [];
    this.#sampled = this.#skipped = 0;
    this.#since = sources.length > 0 ? Date.now() : null;

    const refused = [];
    for (const { name, source } of sources) {
      const compiled = compile(source);
      if (!compiled.ok) {
        refused.push(name);
        continue;
      }
      this.#sources.push({ name, source });
      this.#policies.set(name, {
        name,
        key: keyOf(name),
        program: new Program(compiled),
        meta: parseMeta(source),
        tally: { hits: 0, first: null, last: null, rules: {}, ports: {}, sources: new Map(), faults: 0 },
      });
    }
    return { taken: this.#policies.size, refused };
  }

  get on() {
    return this.#policies.size > 0;
  }

  // What a restart should come back to.
  get sources() {
    return this.#sources;
  }

  get mark() {
    return this.#mark;
  }

  // One copy from the kernel: `{ tag, data }`. Others' samples are not ours.
  note({ tag, data }, at = Date.now()) {
    if (tag !== TAG || !this.on) return;

    /* With no default policy in place the kernel has been seen to run the
     * chain's program twice on a packet, and so to send its copy twice, one
     * straight after the other. The same bytes again at once are that, and
     * are counted once; a retransmission comes later, and differs.
     */
    const same = this.#last !== null && this.#last.length === data.length && this.#last.every((byte, i) => byte === data[i]);
    this.#last = same ? null : data;
    if (same) return;

    const packet = parseFrame(data);
    // The machine talking to itself is not an attack, and would use up the budget.
    if (!packet || packet.src.startsWith("127.") || packet.src === "0:0:0:0:0:0:0:1") return;

    const second = Math.floor(at / 1000);
    if (second !== this.#second) [this.#second, this.#spent] = [second, 0];
    if (++this.#spent > BUDGET) {
      this.#skipped++;
      return;
    }
    this.#sampled++;

    for (const { program, tally } of this.#policies.values()) {
      let result;
      try {
        result = program.exec(packet.frame, {
          payload: packet.payload,
          proto: packet.proto,
          dport: packet.dport,
          sport: packet.sport,
          ...(packet.family === 4 ? { src: packet.src } : {}),
        });
      } catch {
        // An instruction the interpreter does not model: this policy cannot say.
        tally.faults++;
        continue;
      }
      if (!STOPS.has(result.verdict)) continue;

      tally.hits++;
      tally.first ??= at;
      tally.last = at;
      const rule = result.ruleName ?? String(result.rule ?? "");
      tally.rules[rule] = (tally.rules[rule] ?? 0) + 1;
      tally.ports[packet.dport] = (tally.ports[packet.dport] ?? 0) + 1;
      if (tally.sources.has(packet.src) || tally.sources.size < SOURCES) tally.sources.set(packet.src, (tally.sources.get(packet.src) ?? 0) + 1);
    }
  }

  /* Every policy with what it would have stopped, the most first.
   * `inPlace` is the keys of the policies the firewall is running: one of
   * those is stopping its packets already.
   */
  report(inPlace = []) {
    const running = new Set(inPlace);
    const policies = [...this.#policies.values()].map(({ name, key, meta, tally }) => ({
      name,
      description: meta.description ?? null,
      severity: meta.severity ?? null,
      cves: meta.cves ?? [],
      patches: meta.patches ?? null,
      in_place: running.has(key),
      hits: tally.hits,
      first: tally.first,
      last: tally.last,
      rules: tally.rules,
      ports: tally.ports,
      sources: tally.sources.size,
      top_sources: [...tally.sources].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([source, hits]) => ({ source, hits })),
      faults: tally.faults,
    }));
    policies.sort((a, b) => b.hits - a.hits || a.name.localeCompare(b.name));
    return { on: this.on, mark: this.#mark, since: this.#since, sampled: this.#sampled, skipped: this.#skipped, policies };
  }
}
