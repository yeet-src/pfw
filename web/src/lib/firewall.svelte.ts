/* One firewall as the page sees it: its status and metrics, asked for again
 * every second, and the commands that change it. A command's reply is
 * the status after it, so the page shows the change without waiting.
 */
import { toast } from 'svelte-sonner';
import { client, Refused, type Ctl, type Interfaces, type Metrics, type Census, type Offender, type Status } from '#lib/ctl.js';

// The speeds are a sample a second: they are asked for that often, so a
// chart of them has every second as it comes.
const EVERY = 1000;
// The census, while its tab is closed.
const CENSUS_EVERY = 30_000;

export const said = (error: unknown) => (error instanceof Error ? error.message : String(error));

export class Firewall {
	// What it is called, and where its control route is mounted on this address.
	readonly name: string;
	readonly path: string;
	readonly ctl: Ctl;

	status = $state<Status | null>(null);
	metrics = $state<Metrics | null>(null);
	interfaces = $state<Interfaces | null>(null);
	// The sources its policies stopped; null from a firewall too old to say.
	offenders = $state.raw<Offender[] | null>(null);
	// Null on a firewall too old to have them.
	census = $state.raw<Census | null>(null);
	// Why the last poll failed, while it is failing.
	unreachable = $state<string | null>(null);
	// A command is under way: the buttons wait for it.
	busy = $state(false);

	/* The second the newest sample of a speed's history is of. The firewall
	 * sends the last minute with no times on it, so the page keeps count: a
	 * sample that is the same second keeps the same time from one answer to
	 * the next, and a chart can move it left instead of drawing it again.
	 */
	at = $state(0);
	// Packets a second, for longer than the firewall keeps them: [second, packets].
	kept = $state.raw<[number, number][]>([]);
	// How long deciding took, answer by answer: the packets in each bucket since the answer before.
	decided = $state.raw<{ at: number; counts: number[] }[]>([]);

	#history: number[] = [];
	#arrived = 0;
	#buckets: number[] | null = null;

	#timer: ReturnType<typeof setInterval> | null = null;
	#polling = false;
	#beats = 0;
	#watched = false;
	#censusAt = 0;

	// The route this firewall is reached by refuses what changes: see `view` in the service.
	get immutable() {
		return this.status?.immutable === true;
	}

	constructor(name: string, path: string) {
		this.name = name;
		this.path = path;
		this.ctl = client(path);
	}

	start() {
		this.#beat(true);
		this.#timer = setInterval(() => this.#beat(), EVERY);
		return () => {
			if (this.#timer) clearInterval(this.#timer);
		};
	}

	// Whether the census's tab is open on this firewall.
	watch(on: boolean) {
		this.#watched = on;
		if (on) this.#censusAt = 0;
	}

	/* One second's asking. Every answer comes over a connection of its own,
	 * and the firewall counts those packets with the rest: asked for all
	 * together every other second, the page drew its own asking as a wave in
	 * the traffic. So every second asks for as much as any other: the speeds
	 * and the status, and one of the slower things in turn. The census
	 * takes its turn only while its tab is looking. `all` is the
	 * first asking, for everything at once.
	 */
	async #beat(all = false) {
		if (this.#polling || this.busy || document.hidden) return;
		this.#polling = true;
		const census = all || this.#watched || Date.now() - this.#censusAt >= CENSUS_EVERY;
		const turns = ['offenders', 'interfaces', ...(census ? ['census'] : [])];
		const turn = turns[this.#beats++ % turns.length];
		const due = (what: string) => all || turn === what;
		if (due('census')) this.#censusAt = Date.now();
		// A firewall that does not know a command is not unreachable for it.
		const lenient = <T,>(asked: Promise<T>) => asked.catch(() => null);
		try {
			const [status, metrics] = await Promise.all([
				this.ctl.status(),
				this.ctl.metrics(),
				due('interfaces') ? this.ctl.interfaces().then((interfaces) => (this.interfaces = interfaces)) : null,
				due('offenders') ? lenient(this.ctl.offenders().then((reply) => reply.offenders)).then((offenders) => (this.offenders = offenders)) : null,
				due('census') ? lenient(this.ctl.census().then((reply) => reply.census)).then((census) => (this.census = census)) : null
			]);
			// A command that began meanwhile has the newer status.
			if (!this.busy) this.status = status;
			this.#track(metrics);
			this.metrics = metrics;
			this.unreachable = null;
		} catch (error) {
			this.unreachable = said(error);
		} finally {
			this.#polling = false;
		}
	}

	// How many seconds the history moved on since the answer before.
	#moved(next: number[], arrived: number) {
		const before = this.#history;
		const byClock = Math.max(0, Math.round((arrived - this.#arrived) / 1000));
		if (before.length === 0) return null;
		if (next.length > before.length) return next.length - before.length;
		if (next.length < before.length || new Set(next).size < 3) return byClock;
		// The same samples, further left; the last one may still have been filling.
		for (let step = 0; step <= 10; step++) {
			let same = true;
			for (let i = 0; same && i + step < before.length - 1; i++) same = next[i] === before[i + step];
			if (same) return step;
		}
		return byClock;
	}

	#track(metrics: Metrics) {
		const arrived = Date.now();
		const next = metrics.speeds?.packets?.history ?? [];
		const moved = this.#moved(next, arrived);
		const at = moved === null || this.at === 0 ? Math.floor(arrived / 1000) * 1000 : this.at + moved * 1000;
		this.#history = next;
		this.#arrived = arrived;

		// Ten minutes of seconds: the ones this answer has replace what was kept of them.
		const first = at - (next.length - 1) * 1000;
		const older = this.kept.filter(([second]) => second < first && second > at - 600_000);
		this.kept = [...older, ...next.map((value, i): [number, number] => [first + i * 1000, value])];

		const counts = metrics.stats.decide_hist?.counts;
		if (counts) {
			const before = this.#buckets;
			const since = before && before.length === counts.length ? counts.map((n, i) => n - before[i]) : null;
			// Counters that went back began again: nothing to say of that answer.
			if (since && since.every((n) => n >= 0)) this.decided = [...this.decided.slice(-59), { at, counts: since }];
			this.#buckets = counts;
		}
		this.at = at;
	}

	/* Run a command of this firewall, and ask for its state again after. A
	 * refusal is thrown: the caller says how it went.
	 */
	async send<T>(command: (ctl: Ctl) => Promise<T>): Promise<T> {
		this.busy = true;
		try {
			const reply = await command(this.ctl);
			// Most commands answer with the status after them.
			if (reply && typeof reply === 'object' && 'running' in reply) this.status = reply as unknown as Status;
			return reply;
		} finally {
			this.busy = false;
			this.#beat(true);
		}
	}

	// The same, saying what happened or why not; a refusal is thrown again
	// for a form that wants to show it.
	async run<T>(done: string, command: (ctl: Ctl) => Promise<T>) {
		try {
			const reply = await this.send(command);
			toast.success(done);
			return reply;
		} catch (error) {
			toast.error(error instanceof Refused ? error.message : said(error));
			throw error;
		}
	}
}
