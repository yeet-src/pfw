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

const VIEWS = { status, catalog, interfaces, knobs, metrics, offenders, saved };

export function render({ view, data, notice }, format) {
  const p = palette(format === "tty");
  const body = VIEWS[view](data, p);
  return notice ? `${p.ok("✔")} ${p.strong(notice)}\n${body}` : body;
}
