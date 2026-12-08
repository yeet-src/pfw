/* The firewalls this page shows and controls. There is always the one that
 * serves the page, at /ctl. A service may also forward other paths ending
 * in /ctl to the control routes of firewalls elsewhere:
 *
 *   [units.gateway.routes."/fw/web-2/ctl"]
 *   upstream = "ws://100.64.0.2:9477/ctl"
 *
 * and each is a firewall here, named for the part before /ctl. They are
 * found in the list of routes yeet publishes for the address, so the
 * service file is the only place they are written down.
 */
import { toast } from 'svelte-sonner';
import { Refused, type Ctl } from '#lib/ctl.js';
import { Firewall, said } from '#lib/firewall.svelte.js';

const MANIFEST = '/.well-known/yeet/manifest.json';
const LOCAL = '/ctl';

// What to call the firewall that serves the page: the host it was asked at.
function here() {
	const { hostname } = window.location;
	return /^[\d.]+$|:|^localhost$/.test(hostname) ? 'this host' : hostname.split('.')[0];
}

async function discover(): Promise<Firewall[]> {
	let paths: string[] = [];
	try {
		const { routes = [] } = await (await fetch(MANIFEST)).json();
		paths = routes.map((route: { path: string }) => route.path).filter((path: string) => path !== LOCAL && path.endsWith('/ctl'));
	} catch {
		// No list of routes: the one firewall, then.
	}
	// Routes with names say every firewall, this machine's among them; with
	// none there is the one, at /ctl.
	if (paths.length === 0) return [new Firewall(here(), LOCAL)];
	return paths.sort().map((path) => new Firewall(path.split('/').at(-2) ?? path, path));
}

class Fleet {
	firewalls = $state<Firewall[]>([]);
	// The firewall being looked at, by name; null is all of them at once.
	chosen = $state<string | null>(null);
	// The census is shown, in place of the rest, for the firewalls chosen.
	census = $state(false);
	now = $state(Date.now());

	get several() {
		return this.firewalls.length > 1;
	}

	get selected(): Firewall | null {
		return this.several ? (this.firewalls.find((firewall) => firewall.name === this.chosen) ?? null) : (this.firewalls[0] ?? null);
	}

	// A firewall here is reached by a route that only looks: no change is offered on any.
	get immutable() {
		return this.firewalls.some((firewall) => firewall.immutable);
	}

	get busy() {
		return this.firewalls.some((firewall) => firewall.busy);
	}

	start() {
		let stops: (() => void)[] = [];
		let stopped = false;
		const clock = setInterval(() => (this.now = Date.now()), 1000);
		discover().then((firewalls) => {
			if (stopped) return;
			this.firewalls = firewalls;
			stops = firewalls.map((firewall) => firewall.start());
		});
		return () => {
			stopped = true;
			clearInterval(clock);
			for (const stop of stops) stop();
		};
	}

	/* One command on each of `targets`, at once. Says which took it and
	 * which refused, and throws the first refusal for a form to show.
	 */
	async run<T>(targets: Firewall[], done: string, command: (ctl: Ctl) => Promise<T>) {
		if (targets.length === 1) return [await targets[0].run(done, command)];

		const results = await Promise.allSettled(targets.map((firewall) => firewall.send(command)));
		const refused = results.flatMap((result, i) => (result.status === 'rejected' ? [{ firewall: targets[i], error: result.reason }] : []));
		const took = targets.filter((_, i) => results[i].status === 'fulfilled');

		if (took.length > 0) toast.success(`${done}: ${took.map((firewall) => firewall.name).join(', ')}`);
		for (const { firewall, error } of refused) toast.error(`${firewall.name}: ${said(error)}`);
		if (refused.length > 0) {
			const { firewall, error } = refused[0];
			throw new Refused(`${firewall.name}: ${said(error)}`, error instanceof Refused ? error.errors : []);
		}
		return results.map((result) => (result as PromiseFulfilledResult<T>).value);
	}
}

export const fleet = new Fleet();
