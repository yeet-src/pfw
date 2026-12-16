/* What a firewall runs, against what the fleet's files say it should: the
 * comparison a deploy makes (contrib/ops/module_utils/pfw_plan.py), made
 * here to be shown, and each difference with the change to the group's file
 * that would keep what runs.
 *
 * A group's file names a policy of the fleet's own by its path under
 * policies/, and a firewall names it as the deploy pulled it: the remote
 * `ops`, and policies/ before the path.
 */
import type { Fleet, Group, Machine, Route } from '#lib/webconfig/config.svelte.js';
import { splitName, type Status } from '#lib/webconfig/status.js';

const OWN = 'ops:policies/';
const deployed = (policy: string) => (policy.includes(':') ? policy : OWN + policy);
const written = (policy: string) => (policy.startsWith(OWN) ? policy.slice(OWN.length) : policy);

/** A route as pfw names its place: "tcp/8443", "10.1.0.0/16,udp/53,if=eth0". */
export function spec(route: Route) {
	const parts: string[] = [];
	if (route.dst) parts.push(route.dst.includes('/') ? route.dst : `${route.dst}/${route.dst.includes(':') ? 128 : 32}`);
	if (route.port) parts.push(route.port.includes('/') ? route.port.toLowerCase() : `tcp/${route.port}`);
	else if (route.proto) parts.push(route.proto.toLowerCase());
	if (route.iface) parts.push(`if=${route.iface}`);
	return parts.join(',');
}
/** And back: the route a place's name says. */
function route(policy: string, place: string): Route {
	const made: Route = { policy, port: '', proto: '', dst: '', iface: '' };
	for (const word of place.split(',')) {
		if (word.startsWith('if=')) made.iface = word.slice(3);
		else if (word.includes('.') || word.includes(':')) made.dst = word;
		else if (word.includes('/')) made.port = word.startsWith('tcp/') ? word.slice(4) : word;
		else made.proto = word;
	}
	return made;
}

/** What a machine's files say, all told: every machine's, then its group's,
 *  then its tags' that have a file, then its own. A key said later is the one
 *  that holds. */
export function wanted(fleet: Fleet, machine: Machine): Group {
	const named = (name: string) => fleet.groups.find((group) => group.name === name && group.file);
	const layers = [named('all'), named(machine.group), ...[...machine.tags].sort().map(named)].filter((group): group is Group => !!group);
	const told = { ...layers[0], name: machine.group, kind: 'group' as const } as Group;
	for (const layer of layers.slice(1)) {
		for (const key of ['shadow', 'trial', 'interfaces', 'default'] as const) if (layer[key]) told[key] = layer[key];
		for (const key of ['first', 'urls', 'commands'] as const) if (layer[key].length) told[key] = layer[key];
		if (layer.routes.length) told.routes = layer.routes;
		if (layer.knobs.length) told.knobs = layer.knobs;
		if (layer.census) told.census = true;
	}
	if (machine.own.interfaces) told.interfaces = machine.own.interfaces;
	if (machine.own.fit) told.fit = machine.own.fit;
	return told;
}

export type Difference = {
	what: string;
	/** As the files say, and as it runs. */
	wanted: string;
	live: string;
	/** The group's settings changed to say what runs. */
	keep: (group: Group) => void;
};

export function differences(told: Group, status: Status): Difference[] {
	const found: Difference[] = [];

	// With no word either way a deploy uses shadow mode.
	const shadow = told.shadow !== 'false';
	if (shadow !== status.shadow) {
		found.push({
			what: 'Mode',
			wanted: shadow ? 'shadow mode' : 'enforce',
			live: status.shadow ? 'shadow mode' : 'enforce',
			keep: (group) => (group.shadow = String(status.shadow))
		});
	}

	const attached = status.interfaces.map((each) => each.name).sort();
	if (told.interfaces) {
		const said = told.interfaces.split(/\s+/).filter(Boolean).sort();
		if (said.join(' ') !== attached.join(' ')) {
			found.push({ what: 'Interfaces', wanted: said.join(' '), live: attached.join(' ') || 'none', keep: (group) => (group.interfaces = attached.join(' ')) });
		}
	}

	// The places: the default, and a route each.
	const places = new Map<string, string>();
	if (told.default) places.set('default', deployed(told.default));
	for (const each of told.routes) places.set(spec(each), deployed(each.policy));
	const running = new Map<string, string>();
	const first: string[] = [];
	for (const policy of status.policies) {
		const name = splitName(policy.name).source;
		if (policy.place === 'first') first.push(name);
		else running.set(policy.at, name);
	}
	for (const place of new Set([...places.keys(), ...running.keys()])) {
		const said = places.get(place);
		const runs = running.get(place);
		if (said === runs) continue;
		found.push({
			what: place === 'default' ? 'Default policy' : `Route ${place}`,
			wanted: said ? written(said) : 'none',
			live: runs ? written(runs) : 'none',
			keep: (group) => {
				if (place === 'default') return void (group.default = runs ? written(runs) : '');
				// A group that left its routes to another's file takes them as its own.
				group.routes = (group.routes.length ? group.routes : told.routes).filter((each) => spec(each) !== place);
				if (runs) group.routes.push(route(written(runs), place));
			}
		});
	}

	const chain = told.first.map(deployed);
	if (chain.join('\n') !== first.join('\n')) {
		found.push({
			what: 'Policies run first',
			wanted: chain.map(written).join(', ') || 'none',
			live: first.map(written).join(', ') || 'none',
			keep: (group) => (group.first = first.map(written))
		});
	}

	// The knobs of the policies that run: one that is set, against one that is said.
	const seen = new Set<string>();
	for (const policy of status.policies) {
		const name = splitName(policy.name).source;
		if (seen.has(name)) continue;
		seen.add(name);
		const said = new Map(told.knobs.filter((knob) => deployed(knob.policy) === name).map((knob) => [knob.name, knob.value]));
		const set = new Map(policy.knobs.filter((knob) => knob.set).map((knob) => [knob.name, String(knob.value)]));
		for (const knob of new Set([...said.keys(), ...set.keys()])) {
			if (said.get(knob) === set.get(knob)) continue;
			// Said as the default it already has: nothing differs.
			if (!set.has(knob) && String(policy.knobs.find((each) => each.name === knob)?.default) === said.get(knob)) continue;
			found.push({
				what: `Knob ${knob} of ${written(name)}`,
				wanted: said.get(knob) ?? 'the default',
				live: set.get(knob) ?? 'the default',
				keep: (group) => {
					const kept = (group.knobs.length ? group.knobs : told.knobs).filter((each) => !(deployed(each.policy) === name && each.name === knob));
					if (set.has(knob)) kept.push({ policy: written(name), name: knob, value: set.get(knob)! });
					group.knobs = kept;
				}
			});
		}
	}
	return found;
}
