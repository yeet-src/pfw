/* The firewalls of the fleet as they run, to compare with the fleet's
 * files. The server asks each machine over SSH, as a deploy logs in, and
 * only reads: this page does not change a firewall. The control page does.
 */
import { config, type Probe } from '#lib/webconfig/config.svelte.js';
import type { Status } from '#lib/webconfig/status.js';

export type Seen = { status?: Status; version?: string; unreachable?: string };
type Asked = { status: Status; version?: string } | { probe: Probe };

class Live {
	seen = $state<Record<string, Seen>>({});
	/** Why a machine whose firewall does not answer does not. */
	probed = $state<Record<string, Probe>>({});

	/** Asks each of `names` now and every ten seconds, until stopped. */
	watch(names: string[]) {
		let stopped = false;
		const ask = () =>
			Promise.all(
				names.map(async (name) => {
					try {
						const asked = await config.api<Asked>('GET', `/api/status?name=${encodeURIComponent(name)}`);
						if (stopped) return;
						if ('status' in asked) {
							this.seen[name] = { status: asked.status, version: asked.version };
							delete this.probed[name];
						} else {
							this.seen[name] = { unreachable: asked.probe.why ?? asked.probe.state };
							this.probed[name] = asked.probe;
						}
					} catch (error) {
						if (!stopped) this.seen[name] = { unreachable: (error as Error).message };
					}
				})
			);
		void ask();
		const again = setInterval(ask, 10_000);
		return () => {
			stopped = true;
			clearInterval(again);
		};
	}
}

export const live = new Live();
