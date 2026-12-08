/* A command's result as the text of its reply. A result names its view;
 * the view renders the result's data in the palette the client asked for.
 */
import { catalog } from "#/ctl/render/catalog.js";
import { interfaces } from "#/ctl/render/interfaces.js";
import { knobs } from "#/ctl/render/knobs.js";
import { metrics } from "#/ctl/render/metrics.js";
import { palette } from "#/ctl/render/palette.js";
import { status } from "#/ctl/render/status.js";

// The path on a line of its own, then the module, for `pfw` to write there.
const saved = ({ path, module }) => `${path}\n${module}`;

// A source a line: the address, how often, and for what.
const offenders = ({ offenders }, p) =>
  offenders.length === 0
    ? p.label("no source has been logged: a policy lists the ones it stops by calling log() before it decides")
    : offenders.map((o) => `${p.strong(o.source.padEnd(39))}  ${String(o.events).padStart(7)}  ${Object.keys(o.rules).join(", ")}`).join("\n");

// What each policy would have stopped of the copies, the most first.
function census({ census: c }, p) {
  if (!c.on) return p.label("the census is off: on, it counts what each pulled policy would stop, of the packets a tap policy copies");
  const head = `${p.label("census")}  ${p.value(String(c.sampled))} packets run through ${c.policies.length} policies${c.skipped ? `, ${c.skipped} over the budget skipped` : ""}`;
  const hit = c.policies.filter((policy) => policy.hits > 0);
  if (hit.length === 0) return `${head}\n${p.label("none of them would have stopped any")}`;
  return [head, ...hit.map((policy) =>
    `${String(policy.hits).padStart(8)}  ${p.strong(policy.name)}${policy.in_place ? `  ${p.ok("in place")}` : ""}${policy.cves.length ? `  ${p.tag(policy.cves.join(" "))}` : ""}  ${policy.sources} ${policy.sources === 1 ? "address" : "addresses"}`)].join("\n");
}

const VIEWS = { status, catalog, interfaces, knobs, metrics, offenders, census, saved };

export function render({ view, data, notice }, format) {
  const p = palette(format === "tty");
  const body = VIEWS[view](data, p);
  return notice ? `${p.ok("✔")} ${p.strong(notice)}\n${body}` : body;
}
