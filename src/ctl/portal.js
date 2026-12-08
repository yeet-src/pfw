/* The `ctl` portal, served by the keeper: every peer sends one command and
 * gets one reply, then is closed. The command is read whole here and run in
 * the firewall worker; `bin/pfw` is the client, over `yeet dial`.
 *
 * The `view` portal is the same with the commands that change anything
 * refused, before a byte past the header is read. No route of the service
 * leads to it as shipped: a fleet's deploy mounts it for the control page
 * where the fleet is changed through its repository and nowhere else.
 */
import { viewable } from "#/ctl/reads.js";
import { refusal } from "#/ctl/render/refusal.js";
import { readHeader, readSources } from "#/ctl/request.js";
import { ByteStream } from "#/ctl/stream.js";

export const CTL_PORTAL = "ctl";
export const VIEW_PORTAL = "view";

const encoder = new TextEncoder();

async function exchange(firewall, peer, immutable) {
  const stream = new ByteStream(peer);
  let format = "json";
  try {
    const header = await readHeader(stream);
    format = header.format;
    if (immutable) viewable(header);
    return await firewall.ask({ ...header, immutable, sources: await readSources(header, stream) });
  } catch (error) {
    return refusal(format, error);
  }
}

function serve(firewall, name, immutable) {
  const portal = new Portal(name);

  portal.on("peer", async (peer) => {
    const text = await exchange(firewall, peer, immutable);

    // `yeet dial` prints binary frames as output; text frames are console lines.
    if (!peer.closed) peer.write(encoder.encode(`${text}\n`));
    peer.close();
  });

  return portal;
}

export const serveCtl = (firewall) => serve(firewall, CTL_PORTAL, false);
export const serveView = (firewall) => serve(firewall, VIEW_PORTAL, true);
