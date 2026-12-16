/* The firewalls of the fleet as they run, to compare with the fleet's
 * files. The server asks each machine over SSH, as a deploy logs in, and
 * only reads: this page does not change a firewall. The control page does.
 */
import { config, type Fleet, type Machine, type Probe } from '#lib/webconfig/config.svelte.js';
import type { Owner, Status } from '#lib/webconfig/status.js';

export type Seen = { status?: Status; version?: string; unreachable?: string };
type Asked = { status: Status; version?: string } | { probe: Probe };

const AT_ONCE = 4;

class Live {
	seen = $state<Record<string, Seen>>({});
	/** Why a machine whose firewall does not answer does not. */
	probed = $state<Record<string, Probe>>({});

	/** Asks one now: a machine just added, or one whose login was changed. */
	async ask(name: string) {
		delete this.probed[name];
		delete this.seen[name];
		await this.#one(name, () => false);
	}

	async #one(name: string, stopped: () => boolean) {
		try {
			const asked = await config.api<Asked>('GET', `/api/status?name=${encodeURIComponent(name)}`);
			if (stopped()) return;
			if ('status' in asked) {
				this.seen[name] = { status: asked.status, version: asked.version };
				delete this.probed[name];
				// Claimed: the choice was for that deploy, and is done with.
				if (config.claim.includes(name) && asked.status.fleet?.id === config.fleet?.id) config.claim = config.claim.filter((each) => each !== name);
			} else {
				this.seen[name] = { unreachable: asked.probe.why ?? asked.probe.state };
				this.probed[name] = asked.probe;
			}
		} catch (error) {
			if (!stopped()) this.seen[name] = { unreachable: (error as Error).message };
		}
	}

	/** Asks each of `names` now, and again ten seconds after the last has
	 *  answered, until stopped. A few at a time: a browser keeps six
	 *  connections to a server, and machines that do not answer would hold
	 *  them all, with every click waiting behind them. */
	watch(names: string[]) {
		let stopped = false;
		let again: ReturnType<typeof setTimeout> | undefined;
		const round = async () => {
			const left = [...names];
			const ask = async () => {
				for (let name = left.shift(); name && !stopped; name = left.shift()) await this.#one(name, () => stopped);
			};
			await Promise.all(Array.from({ length: AT_ONCE }, ask));
			if (!stopped) again = setTimeout(round, 10_000);
		};
		void round();
		return () => {
			stopped = true;
			clearTimeout(again);
		};
	}
}

export const live = new Live();

/** The other fleet a machine belongs to, when one deployed to it last. */
export function otherFleet(fleet: Fleet, machine: Machine): Owner | null {
	const owner = live.seen[machine.name]?.status?.fleet;
	return owner && fleet.id && owner.id !== fleet.id ? owner : null;
}
