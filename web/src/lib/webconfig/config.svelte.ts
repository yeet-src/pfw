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
	/** The pfw the fleet is kept with, this server's pfw, and what of pfw's tooling the fleet holds a copy of. */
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

/** A native select, drawn as the page's other fields are. */
export const selectField =
	'border-input bg-background focus-visible:ring-ring/50 select-field h-9 rounded-md border pl-2.5 pr-8 text-sm shadow-xs outline-none focus-visible:ring-3 dark:bg-input/30';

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
	tab = $state<'machines' | 'groups' | 'remotes' | 'github' | 'control' | 'deploy'>('machines');
	limit = $state('');
	/** A deploy takes over machines that belong to another fleet. */
	adopt = $state(false);

	/** The token is the end of the address `pfw webconfig` printed. */
	start() {
		this.#token = token();
		if (!this.#token) {
			this.unreachable = 'Open this page from the address pfw webconfig printed: it ends in the token the server asks for.';
			return;
		}
		this.load().catch((error: Error) => (this.unreachable = error.message));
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
	async run(kind: 'plan' | 'deploy', limit: string, adopt = false) {
		this.output = '';
		this.running = kind;
		try {
			const response = await fetch('/api/run', {
				method: 'POST',
				headers: { 'x-pfw-token': this.#token, 'content-type': 'application/json' },
				body: JSON.stringify({ kind, limit, adopt })
			});
			if (!response.ok || !response.body) throw new Error((await response.json()).error);
			const reader = response.body.getReader();
			const decoder = new TextDecoder();
			for (;;) {
				const { done, value } = await reader.read();
				if (done) break;
				this.output += decoder.decode(value, { stream: true });
			}
			await this.load();
		} catch (error) {
			toast.error((error as Error).message);
		} finally {
			this.running = '';
		}
	}
}

export const config = new Config();
