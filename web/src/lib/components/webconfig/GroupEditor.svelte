<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import Field from '#lib/components/webconfig/Field.svelte';
	import InterfacePicker from '#lib/components/webconfig/InterfacePicker.svelte';
	import PolicyPicker from '#lib/components/webconfig/PolicyPicker.svelte';
	import Section from '#lib/components/webconfig/Section.svelte';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { toast } from 'svelte-sonner';
	import { config, selectField, type Group, type Machine, type Policy } from '#lib/webconfig/config.svelte.js';

	let { group, all, policies, machines }: { group: Group; all?: Group; policies: Policy[]; machines: Machine[] } = $props();

	// The group as edited, until it is saved: the file is written whole.
	// svelte-ignore state_referenced_locally
	let d = $state($state.snapshot(group));
	// svelte-ignore state_referenced_locally
	let urls = $state(group.urls.join('\n'));
	// svelte-ignore state_referenced_locally
	let commands = $state(group.commands.join('\n'));
	const groupEdited = $derived(JSON.stringify({ ...d, urls: lines(urls), commands: lines(commands) }) !== JSON.stringify(group));

	// Interfaces are the group's, or each machine's own over it. The machines'
	// are in their own files, and saved with the rest.
	// svelte-ignore state_referenced_locally
	let apiece = $state(machines.some((machine) => machine.own.interfaces) || !group.interfaces);
	let own = $state<Record<string, string>>({});
	const ownOf = (machine: Machine) => own[machine.name] ?? machine.own.interfaces ?? '';
	const moved = $derived(machines.filter((machine) => ownOf(machine) !== (machine.own.interfaces ?? '')));
	const edited = $derived(groupEdited || moved.length > 0);
	function perMachine(to: boolean) {
		apiece = to;
		if (to) {
			own = {};
			d.interfaces = group.interfaces;
			return;
		}
		// The same on all of them: the one most have, to start from.
		const used = machines.map((machine) => machine.own.interfaces ?? '').filter(Boolean);
		d.interfaces ||= used.sort((a, b) => used.filter((x) => x === b).length - used.filter((x) => x === a).length)[0] ?? '';
		own = Object.fromEntries(machines.map((machine) => [machine.name, '']));
	}

	function lines(text: string) {
		return text.split('\n').map((line) => line.trim()).filter(Boolean);
	}

	// The policies in place: a knob belongs to one of them.
	const placed = $derived([...new Set([d.default, ...d.first, ...d.routes.map((route) => route.policy)].filter(Boolean))]);
	// Each knob a policy in place says it has, and any other the file sets.
	const knobs = $derived(
		placed.flatMap((policy) => {
			const known = policies.find((each) => each.name === policy)?.knobs ?? [];
			const set = d.knobs.filter((knob) => knob.policy === policy).map((knob) => knob.name);
			return [...new Set([...known.map((knob) => knob.name), ...set])].map((name) => ({
				policy,
				name,
				about: known.find((knob) => knob.name === name)?.description ?? ''
			}));
		})
	);
	const held = (policy: string, name: string) => d.knobs.find((knob) => knob.policy === policy && knob.name === name)?.value ?? '';
	function hold(policy: string, name: string, value: string) {
		d.knobs = d.knobs.filter((knob) => !(knob.policy === policy && knob.name === name));
		if (value.trim() !== '') d.knobs.push({ policy, name, value: value.trim() });
	}

	// The default policy's knobs are beside it; the others' are with them.
	const defaults = $derived(knobs.filter((each) => each.policy === d.default));
	const others = $derived(knobs.filter((each) => each.policy !== d.default));

	// With no word of the group's own, the fleet's: and shadow mode with none either.
	const inherited = $derived(all?.shadow === 'false' ? 'false' : 'true');
	const mode = $derived(d.shadow || inherited);
	const MODES = [
		{ is: 'true', label: 'Shadow mode', about: 'Counts what the policy would block. Blocks nothing.' },
		{ is: 'false', label: 'Enforce', about: 'Blocks what the policy says to block.' }
	];

	// A machine can name its own interfaces, as one from AWS does: the group's
	// are not what it uses.
	const apart = $derived(machines.filter((machine) => machine.own.interfaces));

	// What the closed sections are set to.
	const some = (count: number, one: string, many = `${one}s`) => (count ? `${count} ${count === 1 ? one : many}` : '');
	const said = (...parts: string[]) => parts.filter(Boolean).join(', ') || 'none';
	const fit = $derived((d.fit || all?.fit) === 'true');

	let route = $state({ policy: '', port: '', dst: '', iface: '' });
	function routed(event: SubmitEvent) {
		event.preventDefault();
		const made = { policy: route.policy.trim(), port: route.port.trim(), proto: '', dst: route.dst.trim(), iface: route.iface.trim() };
		if (!made.policy) return void toast.error('A route names its policy');
		if (!made.port && !made.dst && !made.iface) return void toast.error('A route names a port, a destination or an interface');
		d.routes.push(made);
		route = { policy: '', port: '', dst: '', iface: '' };
	}

	let knob = $state({ policy: '', name: '', value: '' });
	function knobbed(event: SubmitEvent) {
		event.preventDefault();
		const policy = knob.policy || placed[0];
		if (!policy || !knob.name.trim() || !knob.value.trim()) return;
		hold(policy, knob.name.trim(), knob.value);
		knob = { policy: '', name: '', value: '' };
	}

	async function save() {
		const changed = moved.map((machine) => ({ name: machine.name, interfaces: ownOf(machine) }));
		try {
			config.busy = true;
			for (const one of changed) await config.api('POST', '/api/hosts/interfaces', one);
		} catch (error) {
			return void toast.error((error as Error).message);
		} finally {
			config.busy = false;
		}
		if (groupEdited) {
			const ok = await config.act((answer) => answer.said?.replace(/^✔\s*/, '') || 'Saved', '/api/group', {
				name: group.name,
				settings: { ...$state.snapshot(d), urls: lines(urls), commands: lines(commands) }
			});
			if (!ok) return;
		} else {
			await config.load();
			toast.success(`Saved the interfaces of ${changed.map((one) => one.name).join(', ')}`);
		}
		own = {};
	}
	function discard() {
		d = $state.snapshot(group);
		own = {};
		apiece = machines.some((machine) => machine.own.interfaces) || !group.interfaces;
		urls = group.urls.join('\n');
		commands = group.commands.join('\n');
	}
</script>

{#snippet knobRow(each: { policy: string; name: string; about: string }, named: boolean)}
	<div class="grid items-center gap-x-4 gap-y-1 sm:grid-cols-[10rem_8rem_1fr]">
		<label class="truncate font-mono text-sm" for="knob-{each.policy}-{each.name}">{each.name}</label>
		<Input
			id="knob-{each.policy}-{each.name}"
			class="h-8 font-mono"
			placeholder="default"
			value={held(each.policy, each.name)}
			oninput={(event) => hold(each.policy, each.name, event.currentTarget.value)}
		/>
		<span class="text-muted-foreground text-xs">{each.about}{#if named}<span class="block font-mono">{each.policy}</span>{/if}</span>
	</div>
{/snippet}

<div class="grid min-w-0 gap-6">
	<div>
		<h2 class="text-lg font-semibold tracking-tight">{group.name}</h2>
		<p class="text-muted-foreground text-sm">
			{machines.length ? `${some(machines.length, 'machine')} ${machines.length === 1 ? 'uses' : 'use'} these settings.` : 'No machines use these settings yet.'}
			Saved in <span class="font-mono text-xs">inventory/group_vars/{group.name}.yml</span>
		</p>
	</div>

	<Card.Root class="min-w-0">
		<Card.Header>
			<Card.Title>Policy</Card.Title>
			<Card.Description>The rules pfw checks traffic against on these machines.</Card.Description>
		</Card.Header>
		<Card.Content class="grid gap-6">
			<div class="grid gap-2">
				{#if !d.default}
					<p class="text-sm">
						{placed.length ? 'No default policy: traffic no route claims is passed.' : 'This group has no policy yet, so pfw checks nothing on its machines.'}
					</p>
				{/if}
				<PolicyPicker id="default" main value={d.default} {policies} pick={(name) => (d.default = name)} />
			</div>
			{#if defaults.length}
				<div class="grid gap-2.5">
					<p class="text-sm font-medium">Its knobs</p>
					{#each defaults as each (each.name)}{@render knobRow(each, false)}{/each}
				</div>
			{/if}
		</Card.Content>
	</Card.Root>

	<Card.Root class="min-w-0">
		<Card.Header><Card.Title>Mode</Card.Title></Card.Header>
		<Card.Content class="grid gap-3">
			<div class="grid gap-3 sm:grid-cols-2">
				{#each MODES as each (each.is)}
					<label class="flex cursor-pointer gap-3 rounded-lg border p-4 {mode === each.is ? 'border-foreground/50 bg-muted/50' : 'hover:bg-muted/30'}">
						<input class="mt-0.5" type="radio" name="mode" checked={mode === each.is} onchange={() => (d.shadow = each.is)} />
						<span class="grid content-start gap-0.5">
							<span class="font-medium">{each.label}</span>
							<span class="text-muted-foreground">{each.about}</span>
						</span>
					</label>
				{/each}
			</div>
			{#if group.name !== 'all'}
				<p class="text-muted-foreground text-xs">
					{#if d.shadow}
						Set for this group. <button type="button" class="hover:text-foreground underline" onclick={() => (d.shadow = '')}>Use the fleet's default instead</button> ({inherited === 'true' ? 'shadow mode' : 'enforce'})
					{:else}
						This is the fleet's default.
					{/if}
				</p>
			{/if}
		</Card.Content>
	</Card.Root>

	<Card.Root class="min-w-0 gap-0 divide-y py-0">
		<Section title="More policies" says={said(some(d.first.length, 'run first', 'run first'), some(d.routes.length, 'route'))}>
			<div class="grid gap-2.5">
				<div>
					<p class="text-sm font-medium">Run first</p>
					<p class="text-muted-foreground text-xs">Checked before the default policy, on every packet, in this order.</p>
				</div>
				{#each d.first as policy, at (policy)}
					<div class="bg-muted/60 flex items-center justify-between gap-3 rounded-lg px-3 py-1.5">
						<span class="truncate font-mono text-sm">{policy}</span>
						<Button size="sm" variant="outline" onclick={() => d.first.splice(at, 1)}>Remove</Button>
					</div>
				{/each}
				<PolicyPicker label="Add a policy" {policies} without={d.first} pick={(name) => name && !d.first.includes(name) && d.first.push(name)} />
			</div>

			<div class="grid gap-2.5">
				<div>
					<p class="text-sm font-medium">Routes</p>
					<p class="text-muted-foreground text-xs">A different policy for the traffic to one port, address or interface.</p>
				</div>
				{#if d.routes.length}
					<Table.Root>
						<Table.Header>
							<Table.Row>
								<Table.Head>Policy</Table.Head>
								<Table.Head>Port</Table.Head>
								<Table.Head>Destination</Table.Head>
								<Table.Head>Interface</Table.Head>
								<Table.Head></Table.Head>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each d.routes as each, at (at)}
								<Table.Row>
									<Table.Cell class="font-mono">{each.policy}</Table.Cell>
									<Table.Cell class="font-mono">{[each.proto, each.port].filter(Boolean).join('/')}</Table.Cell>
									<Table.Cell class="font-mono">{each.dst}</Table.Cell>
									<Table.Cell class="font-mono">{each.iface}</Table.Cell>
									<Table.Cell class="text-right"><Button size="sm" variant="outline" onclick={() => d.routes.splice(at, 1)}>Remove</Button></Table.Cell>
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>
				{/if}
				<PolicyPicker id="route-policy" label="Choose a policy for a new route" value={route.policy} {policies} pick={(name) => (route.policy = name)} />
				{#if route.policy}
				<form class="grid items-end gap-3 sm:grid-cols-[8rem_10rem_8rem_auto]" onsubmit={routed}>
					<Field label="Port" id="route-port"><Input id="route-port" class="font-mono" placeholder="8443" title="8443, or udp/53" bind:value={route.port} /></Field>
					<Field label="Destination" id="route-dst"><Input id="route-dst" class="font-mono" placeholder="10.1.0.0/16" bind:value={route.dst} /></Field>
					<Field label="Interface" id="route-iface"><Input id="route-iface" class="font-mono" placeholder="eth1" bind:value={route.iface} /></Field>
					<Button type="submit" variant="outline" class="w-fit">Add route</Button>
				</form>
				<p class="text-muted-foreground text-xs">Fill in at least one of port, destination and interface. For UDP, write the port as udp/53.</p>
				{/if}
			</div>

			{#if others.length}
				<div class="grid gap-2.5">
					<p class="text-sm font-medium">Their knobs</p>
					{#each others as each (`${each.policy}\n${each.name}`)}{@render knobRow(each, true)}{/each}
				</div>
			{/if}
			{#if placed.length}
				<div class="grid gap-2.5">
					<div>
						<p class="text-sm font-medium">Set a knob that is not listed</p>
						<p class="text-muted-foreground text-xs">For a policy from a remote that has not been pulled here, whose knobs this page cannot see.</p>
					</div>
					<form class="flex flex-wrap gap-2" onsubmit={knobbed}>
						<select class={selectField} value={knob.policy || placed[0]} onchange={(event) => (knob.policy = event.currentTarget.value)} aria-label="The knob's policy">
							{#each placed as policy (policy)}<option value={policy}>{policy}</option>{/each}
						</select>
						<Input class="w-36 font-mono" placeholder="knob" aria-label="Knob" bind:value={knob.name} />
						<Input class="w-32 font-mono" placeholder="value" aria-label="Value" bind:value={knob.value} />
						<Button type="submit" variant="outline" disabled={!knob.name.trim() || !knob.value.trim()}>Set</Button>
					</form>
				</div>
			{/if}
		</Section>

		<Section title="Safety checks" says={said(`${d.trial || all?.trial || '10m'} trial`, some(lines(urls).length, 'URL'), some(lines(commands).length, 'command'))}>
			<p class="text-muted-foreground text-sm">
				When a deploy changes a firewall that enforces, pfw checks the machine before it keeps the change. It always checks that SSH still works. If a check fails, the change is
				undone.
			</p>
			<Field label="Trial" id="trial" help="If nothing confirms the change in this time, it undoes itself. For example 90s, 10m or 1h.">
				<Input id="trial" class="w-40 font-mono" placeholder={all?.trial || '10m'} bind:value={d.trial} />
			</Field>
			<Field label="Health URLs" id="urls" help={'Sites of yours that should keep answering, one per line. One that does not answer before the change is skipped. {{ ansible_host }} stands for the machine.'}>
				<Textarea id="urls" class="font-mono text-xs" rows={2} placeholder="https://example.com/health" bind:value={urls} />
			</Field>
			<Field label="Health commands" id="commands" help="Run on the machine, one per line. Each has to succeed.">
				<Textarea id="commands" class="font-mono text-xs" rows={2} placeholder="systemctl is-active nginx" bind:value={commands} />
			</Field>
		</Section>

		<Section title="Network interfaces" says={apiece ? [...new Set(machines.map((machine) => ownOf(machine) || d.interfaces).filter(Boolean))].join(', ') || 'not set' : d.interfaces || 'not set'}>
			<p class="text-muted-foreground text-sm">Where pfw checks traffic. Usually the machine's main connection.</p>
			<div class="grid gap-3">
				<label class="flex w-fit items-center gap-2.5 text-sm"><input type="radio" name="interfaces" checked={apiece} onchange={() => perMachine(true)} />Set for each machine</label>
				{#if apiece}
					<div class="ml-6 max-h-96 divide-y overflow-y-auto rounded-lg border">
						{#each machines as machine (machine.name)}
							<InterfacePicker {machine} value={ownOf(machine)} inherited={d.interfaces} pick={(interfaces) => (own[machine.name] = interfaces)} />
						{:else}
							<p class="text-muted-foreground px-4 py-3 text-sm">No machines in this group yet. One added from AWS has its interface set for it.</p>
						{/each}
					</div>
				{/if}
				<label class="flex w-fit items-center gap-2.5 text-sm"><input type="radio" name="interfaces" checked={!apiece} onchange={() => perMachine(false)} />Same on every machine</label>
				{#if !apiece}
					<div class="ml-6 grid gap-1.5">
						<Input class="max-w-xs font-mono" placeholder="eth0" aria-label="The interfaces of every machine" bind:value={d.interfaces} />
						<p class="text-muted-foreground text-xs">The name has to be the same on all of them. For more than one, put a space between.</p>
					</div>
				{/if}
			</div>
		</Section>

		<Section title="Network card changes" says={fit ? 'allowed' : apart.some((machine) => machine.own.fit === 'true') ? 'set on the machine' : 'off'}>
			<label class="flex items-start gap-3 text-sm">
				<input type="checkbox" class="mt-1" bind:checked={() => fit, (on) => (d.fit = String(on))} />
				<span class="grid gap-1">
					<span class="font-medium">Let a deploy change the MTU and queues</span>
					<span class="text-muted-foreground text-xs">
						Some network cards refuse pfw until these are lowered. AWS machines need it, and adding one from AWS turns it on for that machine. The network can drop for a
						moment during the deploy, and large transfers inside AWS get slower.
					</span>
				</span>
			</label>
		</Section>

		<Section title="Census" says={d.census ? 'on' : 'off'}>
			<label class="flex items-start gap-3 text-sm">
				<input type="checkbox" class="mt-1" bind:checked={d.census} />
				<span class="grid gap-1">
					<span class="font-medium">Count what every policy would stop</span>
					<span class="text-muted-foreground text-xs">Tries all the policies in git against this group's traffic, to help you choose. Nothing is blocked, and the counts stay on the machine.</span>
				</span>
			</label>
		</Section>
	</Card.Root>

	{#if edited}
		<div class="bg-popover sticky bottom-4 flex items-center gap-2 rounded-lg border px-4 py-3 text-sm shadow-lg">
			<span>Unsaved changes to <span class="font-medium">{group.name}</span></span>
			<Button class="ml-auto" size="sm" variant="outline" onclick={discard}>Discard</Button>
			<Button size="sm" disabled={config.busy} onclick={save}>Save</Button>
		</div>
	{/if}
</div>
