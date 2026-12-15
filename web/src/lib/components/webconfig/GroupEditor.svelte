<script lang="ts">
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import { toast } from 'svelte-sonner';
	import { config, selectField, type Group, type Policy } from '#lib/webconfig/config.svelte.js';

	let { group, all, policies }: { group: Group; all?: Group; policies: Policy[] } = $props();

	// The group as edited, until it is saved: the file is written whole.
	// svelte-ignore state_referenced_locally
	let d = $state($state.snapshot(group));
	// svelte-ignore state_referenced_locally
	let urls = $state(group.urls.join('\n'));
	// svelte-ignore state_referenced_locally
	let commands = $state(group.commands.join('\n'));
	const edited = $derived(JSON.stringify({ ...d, urls: lines(urls), commands: lines(commands) }) !== JSON.stringify(group));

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

	let first = $state('');
	function runFirst(event: SubmitEvent) {
		event.preventDefault();
		const policy = first.trim();
		if (policy && !d.first.includes(policy)) d.first.push(policy);
		first = '';
	}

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

	const save = () =>
		config.act((answer) => answer.said?.replace(/^✔\s*/, '') || 'Saved', '/api/group', {
			name: group.name,
			settings: { ...$state.snapshot(d), urls: lines(urls), commands: lines(commands) }
		});
	function discard() {
		d = $state.snapshot(group);
		urls = group.urls.join('\n');
		commands = group.commands.join('\n');
	}
</script>

<div class="grid min-w-0 gap-5">
	<Card.Root class="min-w-0">
		<Card.Header>
			<Card.Title class="font-mono">inventory/group_vars/{group.name}.yml</Card.Title>
			<Card.Description>
				{group.kind === 'tag' ? `Settings of the tag ${group.name}, for the machines that have it.` : `What the machines in ${group.name} run.`}
				What is left empty here, every machine's defaults say.
			</Card.Description>
			<Card.Action class="flex gap-2">
				{#if edited}<Button size="sm" variant="ghost" onclick={discard}>Discard</Button>{/if}
				<Button size="sm" disabled={config.busy || !edited} onclick={save}>Save</Button>
			</Card.Action>
		</Card.Header>
		<Card.Content class="grid gap-5 sm:grid-cols-2">
			<div class="grid content-start gap-1.5">
				<Label for="mode">Mode</Label>
				<select id="mode" class="{selectField} w-full" bind:value={d.shadow}>
					<option value="">As every machine: {all?.shadow === 'true' ? 'rehearse' : 'enforce'}</option>
					<option value="true">Rehearse: count, block nothing</option>
					<option value="false">Enforce: verdicts are real</option>
				</select>
				<p class="text-muted-foreground text-xs">Rehearsing is shadow mode: every verdict is counted as “would block”.</p>
			</div>
			<div class="grid content-start gap-1.5">
				<Label for="trial">Trial</Label>
				<Input id="trial" class="font-mono" placeholder="as every machine: {all?.trial || '10m'}" bind:value={d.trial} />
				<p class="text-muted-foreground text-xs">How long an enforcing change waits to be confirmed before it undoes itself: 90s, 10m, 1h.</p>
			</div>
			<div class="grid content-start gap-1.5">
				<Label for="interfaces">Interfaces</Label>
				<Input id="interfaces" class="font-mono" placeholder="left as they are" bind:value={d.interfaces} />
				<p class="text-muted-foreground text-xs">The interfaces pfw is attached to, with spaces between: eth0 eth1.</p>
			</div>
			<div class="grid content-start gap-1.5">
				<Label for="default">Default policy</Label>
				<Input id="default" class="font-mono" list="policies" placeholder="a path under policies/, or REMOTE:PATH" bind:value={d.default} />
				<p class="text-muted-foreground text-xs">The policy of every packet no route claims. Empty for none.</p>
			</div>
			<label class="flex items-start gap-2 text-sm sm:col-span-2">
				<input type="checkbox" class="mt-1" bind:checked={() => (d.fit || all?.fit) === 'true', (on) => (d.fit = String(on))} />
				<span>
					<span class="font-medium">Change the interfaces' MTU and queues where pfw needs it</span>
					<span class="text-muted-foreground block text-xs">AWS machines need this: their network driver refuses pfw otherwise. It is set at every boot too. Large transfers inside AWS get less efficient, and the network can drop for a moment during the deploy. A plan says what it would change.</span>
				</span>
			</label>
			<label class="flex items-start gap-2 text-sm sm:col-span-2">
				<input type="checkbox" class="mt-1" bind:checked={d.census} />
				<span>
					<span class="font-medium">Census</span>
					<span class="text-muted-foreground block text-xs">Count what every policy in git would stop, on the machine. Nothing is blocked and nothing leaves the machine.</span>
				</span>
			</label>
		</Card.Content>
	</Card.Root>

	<Card.Root class="min-w-0">
		<Card.Header>
			<Card.Title>Policies run first</Card.Title>
			<Card.Description>On every packet, before its own policy, in this order.</Card.Description>
		</Card.Header>
		<Card.Content class="grid gap-3">
			{#each d.first as policy, at (policy)}
				<div class="bg-muted/60 flex items-center justify-between gap-3 rounded-lg px-3 py-1.5">
					<span class="truncate font-mono text-sm">{policy}</span>
					<Button size="sm" variant="ghost" onclick={() => d.first.splice(at, 1)}>Remove</Button>
				</div>
			{/each}
			<form class="flex gap-2" onsubmit={runFirst}>
				<Input class="font-mono" list="policies" placeholder="a policy" aria-label="A policy to run first" bind:value={first} />
				<Button type="submit" variant="outline" disabled={!first.trim()}>Add</Button>
			</form>
		</Card.Content>
	</Card.Root>

	<Card.Root class="min-w-0">
		<Card.Header>
			<Card.Title>Routes</Card.Title>
			<Card.Description>A route gives the packets to a port, a destination or an interface a policy of their own.</Card.Description>
		</Card.Header>
		<Card.Content class="grid gap-3">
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
								<Table.Cell class="text-right"><Button size="sm" variant="ghost" onclick={() => d.routes.splice(at, 1)}>Remove</Button></Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			{/if}
			<form class="flex flex-wrap gap-2" onsubmit={routed}>
				<Input class="min-w-56 flex-1 font-mono" list="policies" placeholder="a policy" aria-label="The route's policy" bind:value={route.policy} />
				<Input class="w-36 font-mono" placeholder="8443, udp/53" aria-label="Port" bind:value={route.port} />
				<Input class="w-40 font-mono" placeholder="10.1.0.0/16" aria-label="Destination" bind:value={route.dst} />
				<Input class="w-28 font-mono" placeholder="eth1" aria-label="Interface" bind:value={route.iface} />
				<Button type="submit" variant="outline">Add</Button>
			</form>
		</Card.Content>
	</Card.Root>

	<Card.Root class="min-w-0">
		<Card.Header>
			<Card.Title>Knobs</Card.Title>
			<Card.Description>The values a policy in place reads. Empty is the policy's own default.</Card.Description>
		</Card.Header>
		<Card.Content class="grid gap-2">
			{#each knobs as each (`${each.policy}\n${each.name}`)}
				<div class="flex flex-wrap items-center gap-2">
					<span class="text-muted-foreground w-64 truncate font-mono text-xs" title={each.policy}>{each.policy}</span>
					<Badge class="bg-caution/20 text-foreground font-mono">{each.name}</Badge>
					<Input
						class="h-8 w-32 font-mono"
						aria-label="{each.name} of {each.policy}"
						placeholder="default"
						value={held(each.policy, each.name)}
						oninput={(event) => hold(each.policy, each.name, event.currentTarget.value)}
					/>
					{#if each.about}<span class="text-muted-foreground text-xs">{each.about}</span>{/if}
				</div>
			{:else}
				<p class="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">
					{placed.length ? 'The policies in place say they have no knobs.' : 'Knobs belong to a policy in place: choose a default or a route first.'}
				</p>
			{/each}
			{#if placed.length}
				<form class="mt-2 flex flex-wrap gap-2" onsubmit={knobbed}>
					<select class={selectField} value={knob.policy || placed[0]} onchange={(event) => (knob.policy = event.currentTarget.value)} aria-label="The knob's policy">
						{#each placed as policy (policy)}<option value={policy}>{policy}</option>{/each}
					</select>
					<Input class="w-36 font-mono" placeholder="another knob" aria-label="Knob" bind:value={knob.name} />
					<Input class="w-32 font-mono" placeholder="value" aria-label="Value" bind:value={knob.value} />
					<Button type="submit" variant="outline" disabled={!knob.name.trim() || !knob.value.trim()}>Set</Button>
				</form>
			{/if}
		</Card.Content>
	</Card.Root>

	<Card.Root class="min-w-0">
		<Card.Header>
			<Card.Title>Health checks</Card.Title>
			<Card.Description>What has to answer before a change is kept. A check that fails rolls the change back and stops the deploy.</Card.Description>
		</Card.Header>
		<Card.Content class="grid gap-5 sm:grid-cols-2">
			<div class="grid content-start gap-1.5">
				<Label for="urls">URLs</Label>
				<Textarea id="urls" class="font-mono text-xs" rows={3} placeholder={'http://{{ ansible_host }}/'} bind:value={urls} />
				<p class="text-muted-foreground text-xs">One a line, asked from where the deploy runs. <code>{'{{ ansible_host }}'}</code> is the machine.</p>
			</div>
			<div class="grid content-start gap-1.5">
				<Label for="commands">Commands</Label>
				<Textarea id="commands" class="font-mono text-xs" rows={3} placeholder="pfw status" bind:value={commands} />
				<p class="text-muted-foreground text-xs">One a line, run on the machine.</p>
			</div>
		</Card.Content>
	</Card.Root>
</div>
