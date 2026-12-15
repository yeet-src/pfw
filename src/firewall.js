/* The firewall, as a shared worker: it owns the PfwVm, and with it the XDP
 * hook, the policy and the counters, for as long as the keeper holds its
 * port. Every isolate of the service that opens this script reaches the
 * same one:
 *
 *   the keeper (src/main.js)   brings it up, and sends control requests
 *   a scrape (src/scrape.js)   asks for a telemetry snapshot
 *   a viewer (src/ui/main.jsx) asks for what the terminal app draws
 */
import { READS } from "#/ctl/reads.js";
import { answer } from "#/ctl/reply.js";
import { Firewall } from "#/fw/firewall.js";
import { findInterfaces, listInterfaces, resolveInterfaces } from "#/fw/interfaces.js";
import { SavedState } from "#/fw/saved.js";
import { pause } from "#/fw/waiting.js";
import { document } from "#/metrics/document.js";
import { CTL, FAILED, INIT, READY, REPLY, VIEW, message } from "#/worker/protocol.js";

const SAMPLE_MS = 1000;

// The commands that only look. The rest are logged: `pfw logs` follows them.

/* Comes up as the `pfw` command last left it: on the interfaces it was attached to,
 * enforcing the policy it had. With nothing saved it attaches to the
 * service's `--iface` and passes everything.
 *
 * A saved interface the host does not have, or whose driver refuses pfw, must
 * not keep the firewall down: it comes up without, says so, and keeps trying.
 * With nothing saved it has never run here, and failing is the right answer.
 */
async function bringUp({ ifaces, object, base, stateFile }) {
  const state = new SavedState(stateFile);
  const saved = await state.read();

  const patient = Boolean(saved?.interfaces);
  const { found, missing } = patient ? await findInterfaces(saved.interfaces) : { found: await resolveInterfaces(ifaces), missing: [] };

  const firewall = new Firewall({ interfaces: found, missing, object, base, knobs: saved?.knobs, shadow: saved?.shadow, census: saved?.census });
  await firewall.start({ patient });
  console.log(`pfw: attached to ${firewall.interfaces.map((i) => i.name).join(", ") || "no interface"}`);
  for (const { name, reason } of firewall.waiting.report()) console.log(`pfw: not attached to ${name}, and trying again: ${reason}`);

  await state.restorePolicy(firewall, saved);
  if (firewall.waiting.any) keepTrying(firewall);

  // The VM counts and nothing more; speed is the counters sampled over time.
  setInterval(() => firewall.sample().catch(() => {}), SAMPLE_MS);
  return { firewall, state };
}

/* One change at a time: an attach takes the hook away and gives it back, and
 * neither a command nor another attach may find it half way.
 */
let last = Promise.resolve();
function inTurn(work) {
  const run = last.then(work);
  last = run.catch(() => {});
  return run;
}

// Tries the interfaces `firewall` waits for until there is none left.
function keepTrying(firewall, tries = 0) {
  setTimeout(async () => {
    try {
      const taken = await inTurn(async () => firewall.retry(await listInterfaces()));
      if (taken.length > 0) console.log(`pfw: attached to ${taken.map((i) => i.name).join(", ")}, which it was waiting for`);
    } catch (error) {
      console.log(`pfw: could not try again: ${error?.message ?? error}`);
    }
    // Looking for one that is absent costs nothing, so that stays frequent.
    if (firewall.waiting.any) keepTrying(firewall, firewall.waiting.isRefused ? tries + 1 : 0);
  }, pause(tries));
}

// Brought up once, by the first keeper to ask; a scrape waits on the same promise.
let up = null;
const asked = Promise.withResolvers();

async function snapshot() {
  const { firewall } = await asked.promise.then(() => up);
  return document(firewall.status(), await firewall.stats());
}

const handlers = {
  async [INIT](port, { config }) {
    up ??= bringUp(config);
    asked.resolve();
    try {
      await up;
      port.postMessage(message(READY));
    } catch (error) {
      port.postMessage(message(FAILED, { message: error?.message ?? String(error) }));
    }
  },

  async [CTL](port, { id, request }) {
    const { firewall, state } = await up;
    const reply = () => answer(firewall, state, request);
    const looks = READS.has(request.verb);
    if (!looks) console.log(`pfw: ${request.verb}${request.rest ? ` ${request.rest}` : ""}`);
    port.postMessage(message(REPLY, { id, text: await (looks ? reply() : inTurn(reply)) }));
  },
};

// Everything the terminal app draws, in one message: it asks once a second.
handlers[VIEW] = async (port) => {
  const { firewall } = await asked.promise.then(() => up);
  const stats = await firewall.stats();
  const { rates } = firewall;
  port.postMessage(message(VIEW, {
    report: await firewall.report(stats),
    stats,
    speeds: rates.speeds(),
    ruleSpeeds: rates.ruleSpeeds(),
    window: rates.seconds,
  }));
};

// `yeet:telemetry`'s snapshot protocol, so a scrape is `render({ worker })`.
async function telemetry(port) {
  try {
    port.postMessage({ __telemetry: "snapshot", doc: await snapshot() });
  } catch (error) {
    port.postMessage({ __telemetry: "error", message: String(error?.message ?? error) });
  }
}

/* Every open port, held. A port nothing refers to is collected, and the
 * host then delivers its messages to a fresh port with no handler: the
 * keeper's commands would vanish once the worker had sat idle.
 */
const ports = new Set();

globalThis.onconnect = (event) => {
  const [port] = event.ports;
  ports.add(port);
  port.addEventListener("close", () => ports.delete(port), { once: true });

  port.onmessage = ({ data }) => {
    if (data?.__telemetry === "snapshot") return telemetry(port);
    return handlers[data?.pfw]?.(port, data);
  };
};
