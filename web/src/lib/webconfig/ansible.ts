/* What a plan or a deploy printed, read: Ansible's own lines (its `default`
 * callback), as machines and what happened on each. It is read as it
 * arrives, so a run half way is half a reading.
 *
 * What is not understood is not thrown away: it is kept in `unread`, and a
 * run that failed with no machine to blame says so with those lines. The
 * text itself is always there to be shown whole.
 */
export type Outcome = 'ok' | 'changed' | 'skipped' | 'failed' | 'unreachable';

export type Step = {
	task: string;
	outcome: Outcome;
	/** On which machine it ran, when not the one it is about: `localhost`. */
	on?: string;
	/** What it said: a task's message, or why it failed. */
	said: string[];
	/** What a failed command printed. */
	stderr?: string;
	/** What it changed, or would: the lines of a diff. */
	diff: string[];
	/** How often it was tried again before it passed or failed. */
	retried: number;
	/** A failure that was caught: the run went on. */
	rescued?: boolean;
};

export type Host = {
	name: string;
	steps: Step[];
	/** Its line of the recap, once the run is over for it. */
	recap?: Record<string, number>;
};

export type Run = {
	kind: 'plan' | 'deploy' | '';
	command: string;
	hosts: Host[];
	/** The task being run now. */
	task: string;
	/** How it ended: unset while it runs. */
	ended?: { ok: boolean; said: string };
	warnings: string[];
	/** Ansible's own errors, which are no machine's. */
	errors: string[];
	unread: string[];
};

const RESULT = /^(ok|changed|skipping|fatal|failed|unreachable): \[([^\]\s]+)(?: -> ([^\]]+))?\](.*)$/;
const RETRY = /^FAILED - RETRYING: \[([^\]\s]+)(?: -> [^\]]+)?\]: (.+) \((\d+) retries left\)\.?$/;
const HEADING = /^(PLAY|TASK|RUNNING HANDLER|PLAY RECAP|NO MORE HOSTS LEFT)\b(?: \[(.*)\])? ?\*+$/;
const RECAP = /^(\S+)\s+: ((?:\w+=\d+\s*)+)$/;

/** The fields of a result worth saying, from the JSON or YAML after `=>`. */
function told(detail: string): { said: string[]; stderr?: string } {
	const text = detail.trim();
	if (!text) return { said: [] };
	try {
		const value = JSON.parse(text);
		const msg = value.msg ?? value.message ?? '';
		const said = (Array.isArray(msg) ? msg : [msg]).map(String).filter(Boolean);
		const stderr = String(value.stderr ?? '').trim() || undefined;
		// A command that failed says so in what it printed, not in `msg`.
		return { said: said.length === 1 && said[0] === 'non-zero return code' && stderr ? [] : said, stderr };
	} catch {
		// YAML, as newer Ansible prints: `msg:` and what follows it.
		const lines = text.split('\n');
		const at = lines.findIndex((line) => /^\s*msg:/.test(line));
		if (at < 0) return { said: [] };
		const first = lines[at].replace(/^\s*msg:\s*/, '').replace(/^[|>][+-]?$/, '');
		const rest: string[] = [];
		for (const line of lines.slice(at + 1)) {
			if (/^\s{0,4}\w[\w ]*:/.test(line) && !/^\s*- /.test(line)) break;
			rest.push(line.replace(/^\s*- /, '').trim());
		}
		return { said: [first, ...rest].map((line) => line.replace(/^["']|["']$/g, '')).filter(Boolean) };
	}
}

export function read(text: string): Run {
	const run: Run = { kind: '', command: '', hosts: [], task: '', warnings: [], errors: [], unread: [] };
	const hosts = new Map<string, Host>();
	const host = (name: string) => {
		let found = hosts.get(name);
		if (!found) {
			found = { name, steps: [] };
			hosts.set(name, found);
			run.hosts.push(found);
		}
		return found;
	};

	let task = '';
	let recap = false;
	// A diff is printed before the result it belongs to.
	let diff: string[] = [];
	let diffing = false;
	// The result whose detail, over several lines, is being read.
	let open: { step: Step; detail: string[] } | null = null;
	let retries = new Map<string, number>();
	const close = () => {
		if (!open) return;
		const { said, stderr } = told(open.detail.join('\n'));
		open.step.said = said;
		open.step.stderr = stderr;
		open = null;
	};

	for (const line of text.split('\n')) {
		if (line.startsWith('$ ansible-playbook')) {
			run.command = line.slice(2);
			run.kind = line.includes('--check') ? 'plan' : 'deploy';
			continue;
		}
		// The server runs pfw, which runs the playbook: its line says which.
		const fleet = /^\$ pfw fleet (plan|deploy)\b/.exec(line);
		if (fleet) {
			run.command = line.slice(2);
			run.kind = fleet[1] as 'plan' | 'deploy';
			continue;
		}
		const ended = /^the (plan|deploy) (finished|failed(?: \((\d+)\))?)$/.exec(line);
		if (ended) {
			close();
			run.ended = { ok: ended[2] === 'finished', said: line };
			continue;
		}
		const heading = HEADING.exec(line);
		if (heading) {
			close();
			diffing = false;
			recap = heading[1] === 'PLAY RECAP';
			if (heading[1] === 'TASK' || heading[1] === 'RUNNING HANDLER') {
				task = (heading[2] ?? '').replace(/^[\w.]+ : /, '');
				run.task = task;
				retries = new Map();
			}
			continue;
		}
		if (recap) {
			const counted = RECAP.exec(line.trimEnd());
			if (counted) host(counted[1]).recap = Object.fromEntries(counted[2].trim().split(/\s+/).map((each) => each.split('=')).map(([key, value]) => [key, Number(value)]));
			else if (line.trim()) run.unread.push(line);
			continue;
		}
		// Inside a result's detail: until the brace that closes it, or a blank line.
		if (open) {
			if (line === '}' || line.trim() === '') {
				if (line === '}') open.detail.push(line);
				close();
			} else open.detail.push(line);
			continue;
		}
		if (line.startsWith('--- before') || (diffing && /^(\+\+\+ |@@|[ +-])/.test(line))) {
			diffing = true;
			if (!line.startsWith('--- ') && !line.startsWith('+++ ') && !line.startsWith('@@')) diff.push(line);
			continue;
		}
		diffing = false;
		const retry = RETRY.exec(line);
		if (retry) {
			retries.set(retry[1], (retries.get(retry[1]) ?? 0) + 1);
			continue;
		}
		const result = RESULT.exec(line);
		if (result) {
			const [, word, name, on, rest] = result;
			const outcome: Outcome = /UNREACHABLE!/.test(rest) || word === 'unreachable' ? 'unreachable' : word === 'fatal' || word === 'failed' ? 'failed' : word === 'skipping' ? 'skipped' : (word as Outcome);
			const step: Step = { task, outcome, on, said: [], diff, retried: retries.get(name) ?? 0 };
			diff = [];
			host(name).steps.push(step);
			const detail = rest.replace(/^(?: \(item=.*?\))?(?:: (?:FAILED|UNREACHABLE)!)? ?=> ?/, '');
			if (detail !== rest || rest.includes('=>')) {
				// All of it on the line, or the first line of several.
				if (detail.trim() === '{' || detail.trim() === '') open = { step, detail: detail.trim() ? [detail.trim()] : [] };
				else Object.assign(step, told(detail));
			}
			continue;
		}
		if (line.trim() === '...ignoring') {
			const last = run.hosts.flatMap((each) => each.steps).at(-1);
			if (last) last.rescued = true;
			continue;
		}
		// The playbook names a group of canaries, which a fleet need not have:
		// Ansible warns of it every run, and it says nothing.
		if (/^\[(WARNING|DEPRECATION WARNING)\]:/.test(line) && !/Could not match supplied host pattern, ignoring: canary$/.test(line))
			run.warnings.push(line.replace(/^\[[^\]]+\]:\s*/, ''));
		else if (/^ERROR!/.test(line)) run.errors.push(line.replace(/^ERROR!\s*/, ''));
		else if (run.errors.length && line.trim()) run.errors.push(line);
		else if (/^skipping: no hosts matched/.test(line) || /^included: /.test(line) || !line.trim()) continue;
		else run.unread.push(line);
	}
	close();

	// A failure a block caught, as the recap counts it: the run went on.
	for (const each of run.hosts) {
		const failures = each.steps.filter((step) => step.outcome === 'failed');
		const caught = each.recap?.rescued ?? 0;
		for (const step of failures.slice(0, caught)) step.rescued = true;
	}
	return run;
}

/** How a machine came out of the run, in a word. */
export function came(host: Host, run: Run): 'failed' | 'unreachable' | 'changed' | 'same' | 'running' {
	if (host.steps.some((step) => step.outcome === 'unreachable') || host.recap?.unreachable) return 'unreachable';
	// The last failure is the one that ended it: one before it may have been caught.
	if (host.steps.some((step) => step.outcome === 'failed' && !step.rescued) || host.recap?.failed) return 'failed';
	if (!host.recap && !run.ended) return 'running';
	return host.steps.some((step) => step.outcome === 'changed') ? 'changed' : 'same';
}
