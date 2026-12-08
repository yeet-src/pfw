/* Who the policies stopped. The VM counts, and tells no one who: a policy
 * that calls `log(n)` before it decides has the VM send an event with the
 * packet's addresses, and this keeps the sources of those. A policy that
 * does not log stops packets as before, and none of them is listed here.
 *
 * Kept in memory and bounded: the source heard from longest ago makes room
 * for a new one, and a restart begins again.
 */
const MOST = 1024;
// The ports and rules kept for one source.
const EACH = 12;

const counted = (into, key) => {
  if (key === undefined || key === null || key === "") return;
  if (!(key in into) && Object.keys(into).length >= EACH) return;
  into[key] = (into[key] ?? 0) + 1;
};

export class Offenders {
  #bySource = new Map();
  #most;

  constructor(most = MOST) {
    this.#most = most;
  }

  // One event of the VM's: the verdict it reached and the packet it was for.
  // `would` says the firewall was in shadow mode, and the packet passed.
  note({ src, verdict, rule, route, dport }, { at = Date.now(), would = false } = {}) {
    if (!src || verdict === "pass" || verdict === "none") return;

    let row = this.#bySource.get(src);
    if (!row) {
      if (this.#bySource.size >= this.#most) this.#forget();
      row = { source: src, first: at, last: at, events: 0, would: 0, verdicts: {}, rules: {}, ports: {} };
    }
    // Put again so the map's order is by when each was last heard from.
    this.#bySource.delete(src);
    this.#bySource.set(src, row);

    row.last = at;
    row.events += 1;
    if (would) row.would += 1;
    counted(row.verdicts, verdict);
    counted(row.rules, rule ?? route);
    counted(row.ports, dport || undefined);
  }

  #forget() {
    const [oldest] = this.#bySource.keys();
    this.#bySource.delete(oldest);
  }

  clear() {
    this.#bySource.clear();
  }

  // The most recent first.
  list() {
    return [...this.#bySource.values()].reverse();
  }
}
