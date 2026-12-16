#!/usr/bin/env node
// The server behind `pfw webconfig`: the fleet's menus, as a page.
//
// It runs on the machine that holds the fleet's repository and the SSH key a
// deploy uses, and it changes the fleet the way `pfw menuconfig` does: every
// file is written by the pfw command (`pfw fleet`, `pfw hosts`), git commits,
// and Ansible plans and deploys. Nothing here knows the shape of a file.
//
// It reads the firewalls too, to say whether each runs what its files say:
// `pfw --json status` on the machine, over SSH, the login a deploy uses, held
// to the fleet's known_hosts. It changes no firewall. That is the control
// page's, which a machine's own pfw serves (web/).
//
// Whoever reaches it can deploy to every machine of the fleet. So it listens
// on loopback unless told otherwise, and every request but the page's own
// files has to carry the token it prints when it starts, in a header.
//
// The page is built from web/, beside the control page and with its lib and
// components (`npm --prefix web run build:webconfig`, into
// web/build-webconfig): PFW_WEBCONFIG_PAGE is the directory that holds its
// index.html.
//
// No dependencies: Node's own modules, and one file.

import http from 'node:http';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import { existsSync } from 'node:fs';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const PFW = process.env.PFW_BIN;
const FLEET = process.env.PFW_FLEET;
const LISTEN = process.env.PFW_WEBCONFIG_LISTEN ?? '127.0.0.1:7778';
if (!PFW || !FLEET) {
	console.error('run this as `pfw webconfig [DIR]`: it needs to know where pfw and the fleet are');
	process.exit(2);
}
const here = path.dirname(fileURLToPath(import.meta.url));
// The built page: where pfw said; in a checkout, what `npm run build:webconfig`
// in web/ made; or beside this file in an install.
const PAGE = [process.env.PFW_WEBCONFIG_PAGE, path.join(here, '../web/build-webconfig'), path.join(here, 'page')]
	.filter(Boolean)
	.find((dir) => existsSync(path.join(dir, 'index.html')));
if (!PAGE) {
	console.error('the page is not built: in a checkout of pfw, run `make`, or `npm --prefix web ci && npm --prefix web run build:webconfig`');
	process.exit(2);
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8' };

// A file of the built page, and nothing outside its directory.
async function file(pathname, response) {
	const wanted = path.normalize(path.join(PAGE, decodeURIComponent(pathname)));
	if (wanted !== PAGE && !wanted.startsWith(PAGE + path.sep)) return false;
	let held;
	try {
		held = await readFile(wanted);
	} catch {
		return false;
	}
	const fixed = pathname.includes('/immutable/');
	response.writeHead(200, { 'content-type': TYPES[path.extname(wanted)] ?? 'application/octet-stream', 'cache-control': fixed ? 'public, max-age=31536000, immutable' : 'no-store', 'referrer-policy': 'no-referrer' });
	response.end(held);
	return true;
}
const token = process.env.PFW_WEBCONFIG_TOKEN ?? randomBytes(16).toString('hex');

// A command run to its end: what it printed, and how it left.
function run(command, args, { input, cwd = FLEET, env } = {}) {
	return new Promise((resolve) => {
		const child = spawn(command, args, { cwd, env: { ...process.env, ...env } });
		let out = '';
		let err = '';
		child.stdout.on('data', (chunk) => (out += chunk));
		child.stderr.on('data', (chunk) => (err += chunk));
		child.on('error', (error) => resolve({ code: 127, out, err: String(error.message) }));
		child.on('close', (code) => resolve({ code: code ?? 1, out, err }));
		child.stdin.end(input ?? '');
	});
}
const pfw = (args, input) => run(PFW, ['--no-color', '-C', FLEET, ...args], { input });
const git = (...args) => run('git', ['-C', FLEET, ...args]);

// Something asked for that cannot be done: said to the page as it is.
class Refused extends Error {}
const refuse = (message) => {
	throw new Refused(message);
};
// What pfw said when it would not: its last line, without the mark before it.
const said = (result) => (result.err || result.out).trim().split('\n').pop()?.replace(/^[✘▲]\s*/, '') || 'pfw said nothing';
async function must(result) {
	const done = await result;
	if (done.code !== 0) refuse(said(done));
	return done;
}

// A value that goes to a command as one argument, or one field of a line:
// never an option, never a second line or field.
function word(value, what, { empty = false } = {}) {
	const text = String(value ?? '').trim();
	if (!text && !empty) refuse(`${what} is empty`);
	if (text.startsWith('-') && text !== '-') refuse(`${what} cannot start with a dash`);
	if (/[\t\n\r]/.test(text)) refuse(`${what} cannot hold a tab or a line break`);
	return text;
}

// `pfw fleet show`, as an object: see bin/pfw for the lines.
function read(shown) {
	const fleet = { dir: FLEET, id: '', version: '', pfw: '', copies: [], control: '', immutable: false, origin: '', runner: '', tailnetStep: false, machines: [], remotes: [], groups: [], policies: [] };
	const groups = new Map();
	const policies = new Map();
	for (const line of shown.split('\n')) {
		if (!line) continue;
		const [kind, ...f] = line.split('\t');
		const group = groups.get(f[0]);
		switch (kind) {
			case 'fleet': fleet.dir = f[0]; break;
			case 'id': fleet.id = f[0] ?? ''; break;
			case 'version': fleet.version = f[0] ?? ''; break;
			case 'pfw': fleet.pfw = f[0] ?? ''; break;
			case 'copies': fleet.copies = (f[0] ?? '').split(' ').filter(Boolean); break;
			case 'control': fleet.control = f[0] ?? ''; break;
			case 'immutable': fleet.immutable = f[0] === 'true'; break;
			case 'origin': fleet.origin = f[0] ?? ''; break;
			case 'runner': fleet.runner = f[0] ?? ''; break;
			case 'tailnet-step': fleet.tailnetStep = f[0] === 'yes'; break;
			case 'machine':
				fleet.machines.push({ name: f[0], where: f[1], group: f[2], tags: f[3] && f[3] !== '-' ? f[3].split(',') : [], own: {} });
				break;
			case 'own': {
				const machine = fleet.machines.find((each) => each.name === f[0]);
				if (machine) machine.own[f[1]] = f[2];
				break;
			}
			case 'remote': fleet.remotes.push({ name: f[0], url: f[1], ref: f[2] === '-' ? '' : (f[2] ?? '') }); break;
			case 'group': {
				const made = { name: f[0], kind: f[1], file: f[2] === 'yes', shadow: '', trial: '', interfaces: '', fit: '', default: '', census: false, first: [], routes: [], knobs: [], urls: [], commands: [] };
				groups.set(f[0], made);
				fleet.groups.push(made);
				break;
			}
			case 'set':
				if (group) group[f[1]] = f[1] === 'census' ? f[2] === 'true' : f[2];
				break;
			case 'first': group?.first.push(f[1]); break;
			case 'route': {
				const [policy, port, proto, dst, iface] = f[1].split('|');
				group?.routes.push({ policy, port, proto, dst, iface });
				break;
			}
			case 'knob': group?.knobs.push({ policy: f[1], name: f[2], value: f[3] }); break;
			case 'url': group?.urls.push(f[1]); break;
			case 'command': group?.commands.push(f[1]); break;
			case 'policy': {
				const made = { name: f[0], description: f[1] ?? '', knobs: [] };
				policies.set(f[0], made);
				fleet.policies.push(made);
				break;
			}
			case 'pknob': policies.get(f[0])?.knobs.push({ name: f[1], description: f[2] ?? '' }); break;
		}
	}
	return fleet;
}

// A group's settings, as the lines `pfw fleet group` reads.
function lines(settings) {
	const out = [];
	const put = (...fields) => out.push(fields.join('\t'));
	if (settings.shadow === 'true' || settings.shadow === 'false') put('set', 'shadow', settings.shadow);
	if (settings.trial) put('set', 'trial', word(settings.trial, 'the trial'));
	if (settings.interfaces) put('set', 'interfaces', word(settings.interfaces, 'the interfaces'));
	if (settings.fit === 'true' || settings.fit === 'false') put('set', 'fit', settings.fit);
	if (settings.default) put('set', 'default', word(settings.default, 'the default policy'));
	if (settings.census) put('set', 'census', 'true');
	for (const policy of settings.first ?? []) put('first', word(policy, 'a policy run first'));
	for (const route of settings.routes ?? []) {
		const parts = ['policy', 'port', 'proto', 'dst', 'iface'].map((key) => word(route[key], `a route's ${key}`, { empty: true }));
		if (parts.some((part) => part.includes('|'))) refuse('a route cannot hold a bar');
		put('route', parts.join('|'));
	}
	for (const knob of settings.knobs ?? []) {
		if (String(knob.value ?? '').trim() === '') continue;
		put('knob', word(knob.policy, "a knob's policy"), word(knob.name, "a knob's name"), word(knob.value, `the knob ${knob.name}`));
	}
	for (const url of settings.urls ?? []) put('url', word(url, 'a health URL'));
	for (const command of settings.commands ?? []) put('command', word(command, 'a health command'));
	return out.join('\n') + '\n';
}

async function state() {
	const shown = await must(pfw(['fleet', 'show']));
	const fleet = read(shown.out);
	const [status, branch, last, ansible] = await Promise.all([
		git('status', '--porcelain'),
		git('symbolic-ref', '--short', 'HEAD'),
		git('log', '-1', '--format=%h %s'),
		run('sh', ['-c', 'command -v ansible-playbook'])
	]);
	fleet.changed = status.out.split('\n').filter(Boolean).map((line) => ({ how: line.slice(0, 2).trim(), file: line.slice(3) }));
	fleet.branch = branch.out.trim();
	fleet.commit = last.code === 0 ? last.out.trim() : '';
	fleet.ansible = ansible.code === 0;
	fleet.running = running?.kind ?? '';
	fleet.key = yeetKey !== '';
	fleet.gh = { ...(await gh()), ...(await ghNames(fleet.origin)) };
	return fleet;
}

// The gh command on this machine, and the GitHub account it is logged in to:
// what the page does on GitHub it does as that account. Asked again no
// sooner than every half minute.
let ghSeen = { at: 0, is: { installed: false, account: '' } };
async function gh() {
	if (Date.now() - ghSeen.at < 30_000) return ghSeen.is;
	const asked = await run('gh', ['auth', 'status', '--hostname', 'github.com']);
	const is = { installed: asked.code !== 127, account: asked.code === 0 ? (/account (\S+)/.exec(asked.out + asked.err)?.[1] ?? '') : '' };
	ghSeen = { at: Date.now(), is };
	return is;
}
// The names of the repository's secrets and variables, never a secret's
// value: which of the ones a deploy needs are set. Empty when gh cannot say.
// And how GitHub names the repository in the token it gives a job, which a
// Tailscale identity has to match: repo:OWNER/REPO, or with the owner's and
// the repository's IDs when the organization says so, or the claims of a
// template of the repository's own.
let secretsSeen = { at: 0, origin: '', names: [], variables: [], subject: { prefix: '', claims: [] } };
async function ghSubject() {
	const asked = await run('gh', ['api', 'repos/{owner}/{repo}/actions/oidc/customization/sub']);
	if (asked.code !== 0) return { prefix: '', claims: [] };
	try {
		const said = JSON.parse(asked.out);
		if (said.use_default === false && Array.isArray(said.include_claim_keys)) return { prefix: '', claims: said.include_claim_keys.map(String) };
		return { prefix: typeof said.sub_claim_prefix === 'string' ? said.sub_claim_prefix : '', claims: [] };
	} catch {
		return { prefix: '', claims: [] };
	}
}
async function ghNames(origin) {
	if (!origin || !(await gh()).account) return { secrets: [], variables: [], subject: { prefix: '', claims: [] } };
	if (secretsSeen.origin !== origin || Date.now() - secretsSeen.at >= 30_000) {
		const list = async (kind) => {
			const asked = await run('gh', [kind, 'list', '--json', 'name', '--jq', '.[].name']);
			return asked.code === 0 ? asked.out.split('\n').filter(Boolean) : [];
		};
		secretsSeen = { at: Date.now(), origin, names: await list('secret'), variables: await list('variable'), subject: await ghSubject() };
	}
	return { secrets: secretsSeen.names, variables: secretsSeen.variables, subject: secretsSeen.subject };
}
const github = async (args, input) => {
	const fleet = await fleetNow();
	if (!fleet.origin) refuse('the fleet has no repository on GitHub yet: name it first');
	if (!(await gh()).account) refuse('the gh command is not logged in on this machine: gh auth login, there');
	const done = await run('gh', args, { input });
	if (done.code !== 0) refuse((done.err || done.out).trim().split('\n').pop() || 'gh did not do it');
	return done;
};

// What is not committed, for a person to read before they commit it.
async function diff() {
	await git('add', '--intent-to-add', '--all');
	const head = await git('rev-parse', '--verify', '--quiet', 'HEAD');
	if (head.code !== 0) return { diff: 'Nothing is committed yet: every file of the fleet is new.\n' };
	return { diff: (await git('diff', 'HEAD')).out };
}

// The yeet key a deploy sets machines up with: given when this starts, in
// YEET_API_KEY, or typed into the page. It is held here and nowhere else:
// not in a file, not in the fleet, and never sent back to the page.
let yeetKey = process.env.YEET_API_KEY ?? '';

// How ready a machine is for a deploy, asked of it over SSH: whether the
// login works, whether pfw is there and logged in to yeet, and whether the
// user has the sudo an install and a save need.
const PROBE = `
if ! command -v pfw >/dev/null 2>&1; then echo none
elif ! yeet=$(pfw --no-color config | awk '$1 == "yeet" { print $2 }') || ! "$yeet" whoami --quiet >/dev/null 2>&1; then echo logged-out
elif ! pfw status >/dev/null 2>&1; then echo down
else echo ready; fi
sudo -n true 2>/dev/null && echo sudo || echo no-sudo`;
// A machine's firewall as it runs, read and not changed: its status, or
// when it has none to give, how ready the machine is.
// Its first line also says which pfw it is, which a deploy may move it from.
const STATUS = `if said=$(pfw --json status 2>/dev/null); then echo "status $(pfw --version 2>/dev/null | awk '{ print $NF }')"; printf '%s\\n' "$said"; else ${PROBE}
fi`;
const INTERFACES = String.raw`echo "route $(ip -o route show default 2>/dev/null | sed -n 's/.* dev \([^ ]*\).*/\1/p' | head -n 1)"; ls /sys/class/net`;
async function ssh(name, script) {
	const machine = (await fleetNow()).machines.find((each) => each.name === name) ?? refuse(`${name} is not a machine of this fleet`);
	const { user, host, port } = reach(machine.where);
	if (!host || host.startsWith('-')) refuse(`${name} has no address`);
	return run('ssh', [...SSH, ...(port ? ['-p', port] : []), user ? `${user}@${host}` : host, script], { cwd: FLEET });
}
async function status(name) {
	const asked = await ssh(name, STATUS);
	const [first = '', ...rest] = asked.out.trim().split('\n');
	if (first === 'status' || first.startsWith('status ')) {
		const version = first.slice('status'.length).trim();
		try {
			return { status: JSON.parse(rest.join('\n')), ...(version ? { version } : {}) };
		} catch {
			return { probe: { state: 'down', why: 'pfw status did not print JSON' } };
		}
	}
	return { probe: ready(asked) };
}
async function probe(name) {
	return ready(await ssh(name, PROBE));
}
function ready(asked) {
	const [state = '', sudo = ''] = asked.out.trim().split('\n');
	if (['none', 'logged-out', 'down', 'ready'].includes(state)) return { state, sudo: sudo === 'sudo' };
	const why = asked.err.trim().split('\n').pop() ?? '';
	if (/Permission denied/i.test(why)) return { state: 'no-login', why };
	if (/Host key verification failed|REMOTE HOST IDENTIFICATION/i.test(asked.err)) return { state: 'host-key', why };
	return { state: 'unreachable', why };
}

// A plan or a deploy: one at a time, its output sent as it is printed. The
// last one's is kept, so that a page whose connection dropped, or that was
// opened again, follows it from where it was.
let running = null;
let last = { kind: '', output: '', done: true, pages: new Set() };
function print(run, text) {
	run.output += text;
	for (const page of run.pages) page.write(text);
}
function finish(run, text) {
	running = null;
	run.done = true;
	print(run, text);
	for (const page of run.pages) page.end();
	run.pages.clear();
}
// Sends `response` the output of `run` from character `from` on, and what comes.
function follow(run, response, from = 0) {
	response.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no', 'x-pfw-run': run.kind });
	response.write(run.output.slice(from));
	if (run.done) return void response.end();
	run.pages.add(response);
	response.on('close', () => run.pages.delete(response));
}
function ansible(kind, limit, response, claim) {
	if (running) refuse(`a ${running.kind} is running already`);
	// pfw runs its own playbooks on the fleet, at the version the fleet
	// uses: this server holds no copy of them, and nor does the fleet.
	const args = ['--no-color', '-C', FLEET, 'fleet', kind];
	if (limit) {
		if (!/^[A-Za-z0-9_.,:!&*-]+$/.test(limit) || limit.startsWith('-')) refuse('a limit is hosts, groups or tags, with commas between');
		args.push('--limit', limit);
	}
	// The machines of another fleet's chosen to be claimed, for this one
	// run: any other is still stopped at.
	if (claim.length) args.push(`--claim=${claim.map((name) => word(name, 'a machine')).join(',')}`);
	const child = spawn(PFW, args, { cwd: FLEET, env: { ...process.env, ANSIBLE_NOCOWS: '1', ANSIBLE_FORCE_COLOR: '0', PYTHONUNBUFFERED: '1', YEET_API_KEY: yeetKey } });
	running = { kind, child };
	const run = (last = { kind, output: `$ pfw ${args.slice(3).join(' ')}\n\n`, done: false, pages: new Set() });
	follow(run, response);
	for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text) => print(run, text));
	child.on('error', (error) => finish(run, `\ncould not run pfw: ${error.message}\nthe ${kind} failed\n`));
	child.on('close', (code) => run.done || finish(run, `\n${code === 0 ? `the ${kind} finished` : `the ${kind} failed (${code ?? 1})`}\n`));
	// A page that left does not stop a deploy half way: it runs to its end.
}

let toolsSeen = { at: 0, tools: [] };
const routes = {
	'GET /api/fleet': () => state(),
	'GET /api/diff': () => diff(),
	'GET /api/policy': async ({ query }) => ({ source: (await must(pfw(['fleet', 'policy', word(query.get('name'), 'the policy')]))).out }),
	// The tailnet's Linux machines: each one's name, where SSH finds it, its
	// Tailscale tags, and whether it is offline.
	'GET /api/tailscale': async () => ({
		found: (await must(pfw(['fleet', 'found', 'tailscale']))).out
			.split('\n')
			.filter((line) => line.startsWith('found\t'))
			.map((line) => {
				const [, name, where, about = '-'] = line.split('\t');
				const said = about === '-' ? [] : about.split(', ');
				return { name, where, offline: said.includes('offline'), tags: said.filter((each) => each !== 'offline').flatMap((each) => each.split(',')) };
			})
	}),

	// The tools the fleet needs on this machine, and whether each is
	// there and has the access it needs: `pfw fleet tools`, which `pfw doctor`
	// prints too. Asked again no sooner than every minute, or when told to.
	'GET /api/tools': async ({ query }) => {
		if (query.get('again') === 'true' || Date.now() - toolsSeen.at > 60_000) {
			const listed = (await must(pfw(['fleet', 'tools']))).out
				.split('\n')
				.filter((line) => line.startsWith('tool\t'))
				.map((line) => {
					const [, name, state, what = '', fix = ''] = line.split('\t');
					return { name, state, what, fix };
				});
			toolsSeen = { at: Date.now(), tools: listed };
		}
		return { tools: toolsSeen.tools };
	},

	// The running EC2 instances, as the aws command on this machine lists
	// them, in every region unless one is named: each one's Name tag, where SSH
	// finds it, its id and its region, and the regions that did not answer.
	'GET /api/aws': async ({ query }) => {
		const args = ['fleet', 'found', 'aws'];
		args.push('--region', query.get('region') ? word(query.get('region'), 'the region') : 'all');
		if (query.get('tag')) args.push('--tag', word(query.get('tag'), 'the tag'));
		if (query.get('private') === 'true') args.push('--private');
		const { out } = await must(pfw(args));
		return {
			missed: out.split('\n').filter((line) => line.startsWith('missed\t')).map((line) => line.split('\t')[1]),
			found: out
				.split('\n')
				.filter((line) => line.startsWith('found\t'))
				.map((line) => {
					const [, name, where, id = '', region = query.get('region') ?? ''] = line.split('\t');
					return { name, where, offline: false, tags: id === '-' ? [] : [id], region };
				})
		};
	},

	// The interfaces a machine has, and which one its default route uses: what
	// there is to choose from. A container's own ends of things are left out.
	'GET /api/interfaces': async ({ query }) => {
		const asked = await ssh(word(query.get('name'), "the machine's name"), INTERFACES);
		const [route, ...names] = asked.out.trim().split('\n');
		if (asked.code !== 0 || !route?.startsWith('route ')) refuse('the machine did not say which interfaces it has');
		return { main: route.slice('route '.length).trim(), names: names.filter((name) => name && name !== 'lo' && !/^(veth|cali|lxc)/.test(name)) };
	},

	'GET /api/probe': async ({ query }) => probe(word(query.get('name'), "the machine's name")),
	'GET /api/status': async ({ query }) => status(word(query.get('name'), "the machine's name")),
	'POST /api/key': async ({ body }) => {
		const key = String(body.key ?? '').trim();
		if (/\s/.test(key)) refuse('a key is one word');
		yeetKey = key;
		return {};
	},

	'POST /api/group': async ({ body }) => {
		const name = word(body.name, "the group's name");
		const done = await must(pfw(['fleet', 'group', name], lines(body.settings ?? {})));
		return { said: done.out.trim() };
	},
	'POST /api/hosts/add': async ({ body }) => {
		const args = ['hosts', 'add', word(body.name, "the machine's name"), word(body.where, 'its address')];
		if (body.group) args.push('--group', word(body.group, 'the group'));
		for (const tag of body.tags ?? []) args.push('--tag', word(tag, 'a tag'));
		if (body.canary) args.push('--canary');
		if (body.scan === false) args.push('--no-scan');
		return { said: (await must(pfw(args))).out.trim() };
	},
	'POST /api/hosts/import': async ({ body }) => {
		const from = body.from === 'aws' ? 'aws' : 'tailscale';
		const args = ['hosts', 'import', from, ...(body.names ?? []).map((name) => word(name, 'a machine'))];
		if (body.tag) args.push('--tag', word(body.tag, 'the tag'));
		// The same regions the list was of: a name is made apart from the others in it.
		if (from === 'aws') args.push('--region', body.region ? word(body.region, 'the region') : 'all');
		if (from === 'aws' && body.private) args.push('--private');
		if (body.group) args.push('--group', word(body.group, 'the group'));
		if (body.user) args.push('--user', word(body.user, 'the user'));
		if (body.scan === false) args.push('--no-scan');
		const done = await must(pfw(args));
		// What it warned of is said as well: an add that went through can still
		// have a machine that would not let it in.
		return { said: [done.out.trim(), ...done.err.split('\n').filter((line) => line.startsWith('▲'))].join('\n') };
	},
	// The interfaces of one machine, over its group's; none is as the group says.
	'POST /api/hosts/interfaces': async ({ body }) => {
		const names = String(body.interfaces ?? '').split(/\s+/).filter(Boolean).map((name) => word(name, 'an interface'));
		return { said: (await must(pfw(['hosts', 'interfaces', word(body.name, "the machine's name"), ...(names.length ? names : ['-'])]))).out.trim() };
	},
	// The user a deploy logs in to a machine as; none is the deploy's own.
	'POST /api/hosts/user': async ({ body }) => ({
		said: (await must(pfw(['hosts', 'user', word(body.name, "the machine's name"), body.user ? word(body.user, 'the user') : '-']))).out.trim()
	}),
	'POST /api/hosts/rm': async ({ body }) => ({ said: (await must(pfw(['hosts', 'rm', word(body.name, "the machine's name")]))).out.trim() }),
	'POST /api/hosts/tag': async ({ body }) => {
		const names = (body.names ?? []).map((name) => word(name, 'a machine'));
		if (!names.length) refuse('no machine was named');
		return { said: (await must(pfw(['hosts', body.on === false ? 'untag' : 'tag', word(body.tag, 'the tag'), ...names]))).out.trim() };
	},
	'POST /api/control': async ({ body }) => {
		await must(pfw(['fleet', 'control', body.machine ? word(body.machine, 'the machine') : '-']));
		return {};
	},
	'POST /api/immutable': async ({ body }) => {
		await must(pfw(['fleet', 'immutable', body.on ? 'true' : 'false']));
		return {};
	},
	'POST /api/remotes': async ({ body }) => {
		const listed = (body.remotes ?? []).map((remote) => [word(remote.name, "a remote's name"), word(remote.url, `the URL of ${remote.name}`), word(remote.ref, 'a ref', { empty: true })].join('\t'));
		await must(pfw(['fleet', 'remotes'], listed.join('\n') + '\n'));
		return {};
	},
	// GitHub: the repository and the runner are the fleet's files and git's.
	// The secret and the environment are GitHub's, set with the gh command
	// as the account it is logged in to here.
	'POST /api/github/origin': async ({ body }) => {
		await must(pfw(['fleet', 'origin', body.url ? word(body.url, "the repository's URL") : '-']));
		return {};
	},
	'POST /api/github/runner': async ({ body }) => {
		await must(pfw(['fleet', 'runner', word(body.runner, 'the runner')]));
		return {};
	},
	'POST /api/github/key': async ({ body }) => {
		const named = word(body.file, 'the key file').replace(/^~(?=\/|$)/, os.homedir());
		if (!path.isAbsolute(named)) refuse('name the key file from the root, or from ~');
		const key = await readFile(named, 'utf8').catch(() => refuse(`${named} could not be read on this machine`));
		if (!/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(key)) refuse(`${named} is not a private key`);
		await github(['secret', 'set', 'PFW_DEPLOY_KEY'], key);
		secretsSeen.at = 0;
		return {};
	},
	// What lets a runner of GitHub's join the tailnet for a job: a federated
	// identity made in Tailscale's console, which trusts this repository's
	// jobs. Its client ID and audience are not secrets, and are kept as
	// variables of the repository, with the tag the runner's device takes.
	'POST /api/github/tailscale': async ({ body }) => {
		const id = word(body.clientId, 'the client ID');
		const audience = word(body.audience, 'the audience');
		const tags = word(body.tags || 'tag:ci', 'the tag');
		if (!/^tag:[A-Za-z0-9-]+(,tag:[A-Za-z0-9-]+)*$/.test(tags)) refuse('a tag is tag:NAME, with commas between several');
		await github(['variable', 'set', 'TS_CLIENT_ID', '--body', id]);
		await github(['variable', 'set', 'TS_AUDIENCE', '--body', audience]);
		await github(['variable', 'set', 'TS_TAGS', '--body', tags]);
		secretsSeen.at = 0;
		return {};
	},
	'POST /api/github/environment': async () => {
		await github(['api', '-X', 'PUT', 'repos/{owner}/{repo}/environments/production']);
		return {};
	},
	'POST /api/github/push': async () => {
		const fleet = await fleetNow();
		if (!fleet.origin) refuse('the fleet has no repository on GitHub yet: name it first');
		const branch = (await git('symbolic-ref', '--short', 'HEAD')).out.trim() || refuse('the fleet is on no branch');
		const done = await run('git', ['-C', FLEET, 'push', '-u', 'origin', branch], { env: { GIT_TERMINAL_PROMPT: '0' } });
		if (done.code !== 0) refuse((done.err || done.out).trim().split('\n').pop() || 'git did not push');
		return { said: `${branch} is on GitHub` };
	},

	// Which pfw the fleet uses: said, or with an older fleet's copy of
	// pfw's playbooks taken out as well.
	'POST /api/version': async ({ body }) => {
		await must(pfw(['fleet', 'version', word(body.version, 'the version')]));
		return {};
	},
	'POST /api/migrate': async ({ body }) => {
		const done = await must(pfw(['fleet', 'migrate', ...(body.version ? [word(body.version, 'the version')] : [])]));
		forget();
		return { said: done.out.trim().split('\n')[0].replace(/^✔\s*/, '') };
	},
	'POST /api/commit': async ({ body }) => {
		const message = String(body.message ?? '').trim() || 'fleet: what webconfig changed';
		await must(git('add', '--all'));
		const done = await git('commit', '--quiet', '-m', message);
		if (done.code !== 0) refuse((done.err || done.out).trim().split('\n')[0] || 'git did not commit');
		return { said: (await git('log', '-1', '--format=%h %s')).out.trim() };
	},
	// The last run's output, from a character on: all of it, for a page just opened.
	'GET /api/run': async ({ query, response }) => {
		follow(last, response, Math.max(0, Number(query.get('from')) || 0));
		return null;
	},
	'POST /api/run': async ({ body, response }) => {
		if (body.kind !== 'plan' && body.kind !== 'deploy') refuse('a run is a plan or a deploy');
		ansible(body.kind, String(body.limit ?? '').trim(), response, Array.isArray(body.claim) ? body.claim : []);
		return null;
	}
};

const same = (given) => {
	const mine = Buffer.from(token);
	const theirs = Buffer.from(String(given ?? ''));
	return mine.length === theirs.length && timingSafeEqual(mine, theirs);
};
const allowed = (request) => same(request.headers['x-pfw-token']);

// The machines, as the fleet's files have them: asked of pfw, and kept a
// few seconds, since every machine is asked for its status.
let listed = { at: 0, fleet: null };
async function fleetNow() {
	if (Date.now() - listed.at > 5000) listed = { at: Date.now(), fleet: read((await must(pfw(['fleet', 'show']))).out) };
	return listed.fleet;
}
const forget = () => (listed.at = 0);

// Where SSH finds a machine, as inventory/ says: [USER@]ADDRESS[:PORT].
function reach(where) {
	const [, user = '', host, port = ''] = /^(?:([^@]+)@)?(.+?)(?::(\d+))?$/.exec(where) ?? [];
	return { user, host, port };
}
// One connection a machine, shared by every command for a minute after the last.
const SSH = ['-o', 'BatchMode=yes', '-o', `UserKnownHostsFile=${path.join(FLEET, 'known_hosts')}`, '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=8', '-o', 'ControlMaster=auto', '-o', 'ControlPersist=60s', '-o', 'ControlPath=~/.ssh/pfw-webconfig-%C'];

async function body(request) {
	let text = '';
	for await (const chunk of request) {
		text += chunk;
		if (text.length > 1 << 20) refuse('that is too much to send');
	}
	if (!text) return {};
	try {
		return JSON.parse(text);
	} catch {
		return refuse('what was sent is not JSON');
	}
}

const server = http.createServer(async (request, response) => {
	const url = new URL(request.url, 'http://fleet');
	const reply = (status, value) => {
		response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
		response.end(JSON.stringify(value));
	};
	try {
		if (request.method === 'GET' && !url.pathname.startsWith('/api/')) {
			if (await file(url.pathname === '/' ? '/index.html' : url.pathname, response)) return;
			return reply(404, { error: 'there is nothing here' });
		}
		const route = routes[`${request.method} ${url.pathname}`];
		if (!route) return reply(404, { error: 'there is nothing here' });
		if (!allowed(request)) return reply(401, { error: 'open the page from the address pfw webconfig printed: it carries the token' });
		if (request.method === 'POST') forget();
		const answer = await route({ query: url.searchParams, body: request.method === 'POST' ? await body(request) : {}, response });
		if (answer !== null) reply(200, answer);
	} catch (error) {
		if (response.headersSent) return response.end(`\n${error.message}\n`);
		if (error instanceof Refused) return reply(400, { error: error.message });
		console.error(error);
		reply(500, { error: 'the server failed: its terminal says how' });
	}
});

const at = LISTEN.lastIndexOf(':');
const host = LISTEN.slice(0, at);
const port = Number(LISTEN.slice(at + 1));
server.on('error', (error) => {
	console.error(`pfw webconfig could not listen on ${LISTEN}: ${error.message}`);
	process.exit(1);
});
// The fleet's ID, which its machines are marked with: made now when the
// fleet has none, which changes its all.yml for the next commit.
await pfw(['fleet', 'id']);

server.listen(port, host, () => {
	console.log(`pfw webconfig: the fleet at ${FLEET}`);
	console.log(`  http://${host.includes(':') ? `[${host}]` : host}:${port}/#${token}`);
	if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1') {
		console.log(`  it listens on ${host}, not loopback: whoever has that address and the token above can deploy to every machine`);
	}
	console.log('  Ctrl-C stops it; the fleet\'s files stay as they are');
});
