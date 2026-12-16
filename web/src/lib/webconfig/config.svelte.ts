/* The fleet, as `pfw webconfig` serves it: what its files hold, read from the
 * server, and every change sent back to it. The server has the pfw command
 * write each file, so nothing here knows the shape of one.
 */
import { toast } from 'svelte-sonner';
import { token } from '#lib/webconfig/session.js';

/** `own` is what its file says for it alone, over its group. */
export type Machine = { name: string; where: string; group: string; tags: string[]; own: { interfaces?: string; fit?: string } };
export type Remote = { name: string; url: string; ref: string };
export type Route = { policy: string; port: string; proto: string; dst: string; iface: string };
export type KnobValue = { policy: string; name: string; value: string };
export type Group = {
	name: string;
	kind: 'all' | 'group' | 'tag';
	file: boolean;
	shadow: string;
	trial: string;
	interfaces: string;
	default: string;
	census: boolean;
	/** Whether a deploy may change the interfaces' MTU and queues: `true`, `false`, or as every machine. */
	fit: string;
	first: string[];
	routes: Route[];
	knobs: KnobValue[];
	urls: string[];
	commands: string[];
};
export type Policy = { name: string; description: string; knobs: { name: string; description: string }[] };
export type Fleet = {
	dir: string;
	/** The fleet's own ID, which the machines it deploys to are marked with. */
	id: string;
	/** The pfw the fleet uses, this server's pfw, and what of pfw's tooling the fleet holds a copy of. */
	version: string;
	pfw: string;
	copies: string[];
	control: string;
	immutable: boolean;
	/** The repository on GitHub, and what its workflows run on. */
	origin: string;
	runner: string;
	/** The gh command where the server runs, and the account it is logged in to. */
	gh: { installed: boolean; account: string; secrets: string[]; variables: string[]; subject?: { prefix: string; claims: string[] } };
	/** Whether the fleet's workflows have the step that joins a tailnet. */
	tailnetStep: boolean;
	machines: Machine[];
	remotes: Remote[];
	groups: Group[];
	policies: Policy[];
	changed: { how: string; file: string }[];
	branch: string;
	commit: string;
	ansible: boolean;
	running: string;
	/** Whether the server holds a yeet key to set machines up with. */
	key: boolean;
};

/** How ready a machine is for a deploy, asked of it over SSH. */
export type Probe = { state: 'ready' | 'none' | 'logged-out' | 'down' | 'no-login' | 'host-key' | 'unreachable'; sudo?: boolean; why?: string };

/** Whether a group's settings put any policy in place: with none, pfw runs and checks nothing. */
export const hasPolicy = (group?: Group) => !!group && !!(group.default || group.first.length || group.routes.length);

/** Why a new group cannot have this name, or nothing when it can. */
export function groupWrong(name: string) {
	if (!name) return 'Type a name for the new group.';
	if (/^[0-9]/.test(name)) return 'A group name cannot start with a number.';
	if (/[^A-Za-z0-9_]/.test(name)) return 'A group name can only have letters, numbers and underscores.';
	if (['all', 'ungrouped'].includes(name)) return `${name} is a name Ansible keeps for itself.`;
	return '';
}

/** A native select, drawn as the page's other fields are. */
export const selectField =
	'border-input bg-background focus-visible:ring-ring/50 select-field h-9 rounded-md border pl-2.5 pr-8 text-sm shadow-xs outline-none focus-visible:ring-3 dark:bg-input/30';

// How a run's output ends, as the server writes it, and how long it may say
// nothing before the connection is taken for lost.
const ENDED = /\nthe (plan|deploy) (finished|failed(?: \(\d+\))?)\n$/;
const QUIET_MS = 45_000;

class Config {
	fleet = $state<Fleet | null>(null);
	/** Why the fleet could not be read, when it could not. */
	unreachable = $state('');
	busy = $state(false);
	/** What the last plan or deploy printed, and which it is while it runs. */
	output = $state('');
	running = $state('');
	#token = '';

	/** Which menu is open, and the machines a plan or a deploy is limited to. */
	tab = $state<'machines' | 'groups' | 'deploy' | 'settings'>('machines');
	limit = $state('');
	/** The group whose settings are open. */
	group = $state('');
	/** The machines of another fleet's that the next deploy claims for this one. Held
	 *  here until it has, and written nowhere: it is for the one deploy. */
	claim = $state<string[]>([]);

	/** Opens a group's settings, from wherever it is named. */
	openGroup(name: string) {
		this.group = name;
		this.tab = 'groups';
	}

	/** The token is the end of the address `pfw webconfig` printed. */
	start() {
		this.#token = token();
		if (!this.#token) {
			this.unreachable = 'Open this page from the address pfw webconfig printed: it ends in the token the server asks for.';
			return;
		}
		this.load()
			.then(() => void this.#resume())
			.catch((error: Error) => (this.unreachable = error.message));
	}

	async api<T = Record<string, string>>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
		const response = await fetch(path, {
			method,
			headers: { 'x-pfw-token': this.#token, ...(body ? { 'content-type': 'application/json' } : {}) },
			body: body ? JSON.stringify(body) : undefined
		});
		const answer = await response.json().catch(() => ({ error: 'the server did not answer' }));
		if (!response.ok) throw new Error(answer.error ?? `the server said ${response.status}`);
		return answer;
	}

	async load() {
		this.fleet = await this.api<Fleet>('GET', '/api/fleet');
		this.unreachable = '';
	}

	/** Does one thing, says how it went, and reads the fleet again. */
	async act(done: string | ((answer: Record<string, string>) => string), path: string, body: unknown): Promise<boolean> {
		this.busy = true;
		try {
			const answer = await this.api('POST', path, body);
			await this.load();
			toast.success(typeof done === 'function' ? done(answer) : done);
			return true;
		} catch (error) {
			toast.error((error as Error).message);
			return false;
		} finally {
			this.busy = false;
		}
	}

	/** A plan or a deploy, its output kept as Ansible prints it. */
	async run(kind: 'plan' | 'deploy', limit: string) {
		this.output = '';
		this.running = kind;
		try {
			const response = await fetch('/api/run', {
				method: 'POST',
				headers: { 'x-pfw-token': this.#token, 'content-type': 'application/json' },
				body: JSON.stringify({ kind, limit, claim: this.claim })
			});
			if (!response.ok) throw new Error((await response.json()).error);
			await this.#read(response).catch(() => {});
			await this.#follow();
		} catch (error) {
			toast.error((error as Error).message);
		} finally {
			this.running = '';
		}
	}

	/** Reads what a run prints until it ends, the connection does, or nothing
	 *  has come for a while: then whoever asked asks for the rest. */
	async #read(response: Response) {
		const reader = response.body!.getReader();
		const decoder = new TextDecoder();
		for (;;) {
			let timer: ReturnType<typeof setTimeout> | undefined;
			const quiet = new Promise<{ done: true; value: undefined }>((resolve) => (timer = setTimeout(() => resolve({ done: true, value: undefined }), QUIET_MS)));
			const { done, value } = await Promise.race([reader.read(), quiet]).finally(() => clearTimeout(timer));
			if (done) return void reader.cancel().catch(() => {});
			this.output += decoder.decode(value, { stream: true });
		}
	}

	/** Follows the run to its end. It is the server's, and goes on whether or
	 *  not this page is connected to it. */
	async #follow() {
		for (let missed = 0; !ENDED.test(this.output); ) {
			const response = await fetch(`/api/run?from=${this.output.length}`, { headers: { 'x-pfw-token': this.#token } }).catch(() => null);
			if (response?.ok) {
				if (!response.headers.get('x-pfw-run')) throw new Error("The page's server was started again, and no longer has what the run printed. Plan to see where the machines are.");
				missed = 0;
				await this.#read(response).catch(() => {});
			} else if (++missed > 30) throw new Error("The page's server does not answer. A deploy it was running may still be going.");
			if (!ENDED.test(this.output)) await new Promise((resolve) => setTimeout(resolve, 2000));
		}
		await this.load();
	}

	/** Picks up a run that was going when this page was opened. */
	async #resume() {
		const kind = this.fleet?.running;
		if (kind !== 'plan' && kind !== 'deploy') return;
		this.output = '';
		this.running = kind;
		this.tab = 'deploy';
		await this.#follow()
			.catch((error: Error) => toast.error(error.message))
			.finally(() => (this.running = ''));
	}
}

export const config = new Config();
