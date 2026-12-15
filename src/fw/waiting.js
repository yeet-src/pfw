/* The interfaces a firewall should be on and is not: the host has none of
 * that name yet, or the driver would not take it. Each is `{ name, index }`,
 * the very object a route for it holds, so an index learned later is the
 * route's as well. `index` is null while the host has no such interface.
 */
export const MISSING = "the host has no interface of that name";

// The first try soon, for what clears up as the host finishes booting. Then
// less and less often: each try loads the engine, which is seconds of work.
const FIRST_TRY_MS = 5_000;
const LONGEST_MS = 300_000;

export const pause = (tries) => Math.min(FIRST_TRY_MS * 2 ** tries, LONGEST_MS);

export class Waiting {
  // interface -> why it is not attached
  #why = new Map();

  get interfaces() {
    return [...this.#why.keys()];
  }

  get any() {
    return this.#why.size > 0;
  }

  // Whether one is there and was refused, not merely absent.
  get isRefused() {
    return this.interfaces.some(({ index }) => index !== null);
  }

  // `iface` as the object waited for under its name, with its index now.
  known(iface) {
    const waited = this.interfaces.find(({ name }) => name === iface.name);
    return waited ? Object.assign(waited, { index: iface.index }) : iface;
  }

  add(iface, why) {
    // yeet says "BPF launch failed: " once for each layer the error came through.
    this.#why.set(iface, (why?.message ?? String(why)).replace(/^(BPF launch failed: )+/, ""));
  }

  // Only the ones `keep` says yes to.
  keep(keep) {
    for (const iface of this.interfaces) if (!keep(iface)) this.#why.delete(iface);
  }

  report() {
    return [...this.#why].map(([{ name, index }, reason]) => ({ name, index, reason }));
  }
}
