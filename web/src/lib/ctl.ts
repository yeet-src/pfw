/* The control protocol, from a browser: docs/protocol.md. One WebSocket to
 * a firewall's /ctl is one command: the request goes up as bytes, a header line and then
 * any policy sources, each counted; one line of JSON comes back and the
 * service closes.
 */
export type Knob = {
	name: string;
	kind: 'number' | 'string';
	default: number | string;
	value: number | string;
	set: boolean;
	about?: string;
};

export type PolicyInPlace = {
	at: string;
	place: 'default' | 'first' | 'route';
	name: string;
	rules?: string[];
	knobs: Knob[];
	applied_at: number | null;
};

export type Timing = { runs?: number; ns?: number };

export type Program = {
	at: string;
	policy: string;
	rules: Record<string, number>;
	enforced_rules: Record<string, number>;
	timing: Record<string, Timing>;
};

export type Status = {
	ok: boolean;
	running: boolean;
	// Asked on a route that refuses what changes: the page offers no change.
	immutable?: boolean;
	started_at: number | null;
	interfaces: { name: string; index: number }[];
	// The ones it should be on and is not, from a pfw that waits for them.
	waiting?: { name: string; index: number | null; reason: string }[];
	policy: PolicyInPlace | null;
	policies: PolicyInPlace[];
	shadow: boolean;
	shadowed: number;
	counters: { seen: number; passed: number; dropped: number; rsts: number; bans: number; faults: number };
	programs?: Program[];
	trial: { until: number } | null;
	lapsed_at: number | null;
	previous: { at: string; name: string }[] | null;
};

// What one policy would have stopped, of the packets a tap policy copied.
export type Counted = {
	name: string;
	description: string | null;
	severity: string | null;
	cves: string[];
	patches: string | null;
	in_place: boolean;
	hits: number;
	first: number | null;
	last: number | null;
	rules: Record<string, number>;
	ports: Record<string, number>;
	sources: number;
	top_sources: { source: string; hits: number }[];
};
export type Census = { on: boolean; since: number | null; sampled: number; skipped: number; policies: Counted[] };

export type Speed = { now: number; mean: number; peak: number; history: number[] };

export type Metrics = {
	ok: boolean;
	attached: boolean;
	stats: Record<string, unknown> & {
		programs?: Program[];
		decide_ns?: number;
		decide_hist?: { bounds: number[]; counts: number[] };
	};
	speeds: Record<string, Speed> | null;
	ruleSpeeds: Record<string, number>;
	window: number;
};

// A source a policy stopped: how often, for what, and when. `would` is how
// many of those were in shadow mode, and passed.
export type Offender = { source: string; first: number; last: number; events: number; would: number; verdicts: Record<string, number>; rules: Record<string, number>; ports: Record<string, number> };

export type Interface = { name: string; index: number; up: boolean; loopback: boolean; addresses: string[] };
export type Interfaces = { ok: boolean; available: Interface[]; attached: string[] };

export type KnobsOf = { policy: string; state: 'enforcing' | 'other'; at: string[]; knobs: Knob[] };
export type KnobsReply = KnobsOf & { ok: boolean; policies: KnobsOf[] };

export type CompileError = { line?: number; text: string };
export type Checked = {
	name: string;
	ok: boolean;
	rules: string[];
	errors: CompileError[];
	meta: { description: string | null; severity: string | null; cves: string[]; tags: string[] };
	knobs: Knob[];
};
export type Catalog = { ok: boolean; entries: Checked[] };

export type Source = { name: string; source: string };

// A refusal: what the firewall said, and where a policy did not compile.
export class Refused extends Error {
	errors: CompileError[];
	constructor(message: string, errors: CompileError[] = []) {
		super(message);
		this.errors = errors;
	}
}

// pfw gives the exchange 100 seconds: attach and detach load the engine again.
const TIMEOUT = 100_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const counted = ({ name, source }: Source) => `${encoder.encode(source).length} ${name}`;

// `path` is where a firewall's control route is mounted on this address.
function address(path: string) {
	const { protocol, host } = window.location;
	return `${protocol === 'https:' ? 'wss' : 'ws'}://${host}${path}`;
}

/* Send `request`, the whole of it, and answer what came back. The reply is
 * read to the close: it may come as several frames, binary or text.
 */
function exchange(path: string, request: string): Promise<string> {
	return new Promise((resolve, reject) => {
		const socket = new WebSocket(address(path));
		socket.binaryType = 'arraybuffer';
		let reply = '';
		let opened = false;

		const late = setTimeout(() => {
			socket.close();
			reject(new Refused('The firewall did not answer in time'));
		}, TIMEOUT);

		socket.onopen = () => {
			opened = true;
			socket.send(encoder.encode(request));
		};
		socket.onmessage = ({ data }) => {
			reply += typeof data === 'string' ? data : decoder.decode(data, { stream: true });
		};
		socket.onclose = () => {
			clearTimeout(late);
			if (reply.trim()) resolve(reply);
			else reject(new Refused(opened ? 'The firewall closed without answering' : `Cannot reach the firewall at ${path}`));
		};
	});
}

async function ask<T>(path: string, request: string): Promise<T> {
	const text = await exchange(path, request);
	let reply: T & { ok: boolean; error?: string; errors?: CompileError[] };
	try {
		reply = JSON.parse(text);
	} catch {
		throw new Refused(`Not a reply: ${text.slice(0, 200)}`);
	}
	if (reply.error) throw new Refused(reply.error, reply.errors ?? []);
	return reply;
}

// `confirm=<time> ` and `at=<place> `, in the order the service reads them.
const words = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(' ');
const names = (list: string[]) => list.join(',');

export type Change = { confirm?: string | null };
export type Placed = Change & { at?: string | null };

// The commands of the firewall whose control route is at `path`.
export function client(path: string) {
	const send = <T>(request: string) => ask<T>(path, request);
	return {
		status: () => send<Status>('status\n'),
		metrics: () => send<Metrics>('metrics\n'),
		offenders: () => send<{ ok: boolean; offenders: Offender[] }>('offenders\n'),
		interfaces: () => send<Interfaces>('interfaces\n'),
		census: () => send<{ ok: boolean; census: Census }>('census\n'),
		// Count with these policies: each travels as it does for a check.
		censusOn: (policies: Source[]) =>
			send<{ ok: boolean; census: Census }>(`census-on ${policies.length}\n${policies.map((policy) => `${counted(policy)}\n${policy.source}`).join('')}`),
		censusOff: () => send<{ ok: boolean; census: Census }>('census-off\n'),
		knobs: () => send<KnobsReply>('knobs 0\n'),

		attach: (interfaces: string[]) => send<Status>(`attach ${names(interfaces)}\n`),
		detach: (interfaces: string[]) => send<Status>(`detach ${names(interfaces)}\n`),

		apply: (policy: Source, { confirm, at }: Placed = {}) =>
			send<Status>(`${words('apply', confirm && `confirm=${confirm}`, at && `at=${at}`, counted(policy))}\n${policy.source}`),
		clear: (at?: string | null) => send<Status>(`${words('clear', at && `at=${at}`)}\n`),

		shadow: () => send<Status>('shadow\n'),
		enforce: ({ confirm }: Change = {}) => send<Status>(`${words('enforce', confirm && `confirm=${confirm}`)}\n`),
		confirm: () => send<Status>('confirm\n'),
		rollback: () => send<Status>('rollback\n'),

		// Compiles it and changes nothing.
		check: (policy: Source) => send<Catalog>(`check 1 check=1\n${counted(policy)}\n${policy.source}`),

		// Of the policy in place that has the knob, which must be one policy's alone.
		knobSet: (knob: string, value: string) => send<KnobsReply>(`knob-set 0 ${knob} ${value}\n`),
		knobUnset: (knob: string) => send<KnobsReply>(`knob-unset 0 ${knob}\n`),

		// Of the policy carried, in place or not: what it holds before it is applied.
		knobsOf: (policy: Source) => send<KnobsReply>(`knobs 1\n${counted(policy)}\n${policy.source}`),
		knobSetFor: (policy: Source, knob: string, value: string) => send<KnobsReply>(`knob-set 1 ${knob} ${value}\n${counted(policy)}\n${policy.source}`),
		knobUnsetFor: (policy: Source, knob: string) => send<KnobsReply>(`knob-unset 1 ${knob}\n${counted(policy)}\n${policy.source}`)
	};
}

export type Ctl = ReturnType<typeof client>;
