/* The commands that only look. Everything else changes the firewall, or
 * sends something on its behalf.
 *
 * READS are not logged (`pfw logs` follows the rest). VIEWS are what the
 * immutable route answers: the reads, but for `saved`, which hands over
 * the whole state for the host to keep and is the `pfw` command's alone.
 */
export const READS = new Set(["status", "metrics", "interfaces", "check", "knobs", "saved", "offenders", "census"]);
export const VIEWS = new Set([...READS].filter((verb) => verb !== "saved"));

export const IMMUTABLE = "Immutable mode: this route changes nothing. A change is made in the fleet's repository and deployed";

// Throws for a command the immutable route does not answer.
export function viewable({ verb }) {
  if (!VIEWS.has(verb)) throw new Error(IMMUTABLE);
}
