<script lang="ts">
	// The machines Tailscale or AWS knows, to add from: found by name, the
	// ones the fleet has not got first, ticked and added
	// together. Both are asked with the command on the machine the server runs
	// on, with the access that command has there.
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import Field from '#lib/components/webconfig/Field.svelte';
	import GroupField from '#lib/components/webconfig/GroupField.svelte';
	import { live } from '#lib/webconfig/live.svelte.js';
	import { config, groupWrong, selectField, type Fleet } from '#lib/webconfig/config.svelte.js';

	let { fleet, from = 'tailscale', check }: { fleet: Fleet; from?: 'tailscale' | 'aws'; check: (names: string[]) => Promise<void> } = $props();
	const source = $derived(from === 'aws' ? 'AWS' : 'Tailscale');
	// AWS: which instances, which of their addresses, and one region to ask in
	// place of all of them.
	let aws = $state({ region: '', tag: '', private: false });

	const groups = $derived(fleet.groups.filter((group) => group.kind === 'group').map((group) => group.name));

	type Found = { name: string; where: string; offline: boolean; tags: string[]; region?: string };
	// The regions found in, the one shown, and the ones that did not answer.
	let region = $state('');
	let missed = $state<string[]>([]);
	let found = $state<Found[] | null>(null);
	let listing = $state(false);
	let refused = $state('');
	let take = $state({ user: '', group: '' });
	let search = $state('');
	let ticked = $state<Record<string, boolean>>({});
	const held = (name: string) => fleet.machines.find((machine) => machine.name === name);

	async function list() {
		listing = true;
		refused = '';
		try {
			const asked = from === 'aws' ? `/api/aws?${new URLSearchParams({ region: aws.region.trim(), tag: aws.tag.trim(), private: String(aws.private) })}` : '/api/tailscale';
			const answer = await config.api<{ found: Found[]; missed?: string[] }>('GET', asked);
			found = answer.found;
			missed = answer.missed ?? [];
			if (!found.some((each) => each.region === region)) region = '';
		} catch (error) {
			refused = (error as Error).message;
		} finally {
			listing = false;
		}
	}
	$effect(() => {
		if (!found && !listing && !refused) void list();
	});

	// The ones to add are first, then the offline, then the ones here already.
	const rank = (each: Found) => (held(each.name) ? 2 : each.offline ? 1 : 0);
	const regions = $derived([...new Set((found ?? []).map((each) => each.region ?? ''))].filter(Boolean).sort());
	const shown = $derived(
		(found ?? [])
			.filter((each) => !region || each.region === region)
			.filter((each) => {
				const words = search.toLowerCase().split(/\s+/).filter(Boolean);
				const text = `${each.name} ${each.where} ${each.tags.join(' ')} ${each.region ?? ''}`.toLowerCase();
				return words.every((word) => text.includes(word));
			})
			.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, undefined, { numeric: true }))
	);
	const fresh = $derived((found ?? []).filter((each) => !held(each.name)).length);
	const chosen = $derived(shown.filter((each) => ticked[each.name] && !held(each.name)).map((each) => each.name));
	// Why the machines ticked cannot be added yet.
	const wrong = $derived(chosen.length ? groupWrong(take.group) : '');
	const addable = $derived(shown.filter((each) => !held(each.name) && !each.offline));
	function tickAll() {
		const to = !addable.every((each) => ticked[each.name]);
		for (const each of addable) ticked[each.name] = to;
	}

	// What an import from AWS said: what it worked out for each machine.
	let told = $state('');
	// The ones just added, and whether each has said it lets a deploy in.
	let added = $state<string[]>([]);
	const waiting = $derived(added.filter((name) => !live.seen[name]).length);
	const out = $derived(added.filter((name) => ['no-login', 'host-key', 'unreachable'].includes(live.probed[name]?.state ?? '')));
	// What it said of a machine that would not let it in is not so once it does.
	$effect(() => {
		if (out.length) told = '';
	});
	async function add(names: string[]) {
		told = '';
		added = [];
		const done = names.length === 1 ? `${names[0]} is in the fleet` : `${names.length} machines are in the fleet`;
		const said = (answer: { said?: string }) => {
			if (from === 'aws') told = answer.said ?? '';
			added = names;
			return done;
		};
		const ok = await config.act(said, '/api/hosts/import', {
			names,
			from,
			region: aws.region.trim(),
			private: aws.private,
			tag: from === 'aws' ? aws.tag.trim() : '',
			user: take.user.trim(),
			group: take.group.trim()
		});
		if (ok) {
			ticked = {};
			void check(names);
		}
	}
</script>

<div class="grid grid-cols-[minmax(0,1fr)] gap-5">
	<div class="flex flex-wrap items-start gap-x-4 gap-y-3">
		<Field
			class="max-w-md"
			label="Log in as"
			id="take-user"
			help={from === 'aws' ? 'The SSH user on the machine: admin on Debian, ubuntu on Ubuntu, ec2-user on Amazon Linux. Empty uses your own username.' : 'The SSH user on the machine. Empty uses your own username.'}
		>
			<Input id="take-user" class="w-52 font-mono" placeholder="your username" bind:value={take.user} />
		</Field>
		<GroupField id="take-group" {groups} bind:value={take.group} />
	</div>
	{#if added.length && waiting}
		<p class="rounded-lg border px-4 py-3 text-sm">Added. Checking that pfw can log in…</p>
	{:else if added.length && !out.length}
		<div class="bg-good/10 border-good/40 grid gap-2 rounded-lg border px-4 py-3 text-sm">
			<p class="font-medium">{added.length === 1 ? `${added[0]} is added, and the login works.` : `${added.length} machines are added, and the login works on all of them.`} Add more, or review and deploy.</p>
			{#if told}
				<details open={told.includes('▲')}>
					<summary class="text-muted-foreground hover:text-foreground w-fit cursor-pointer">What pfw set for {added.length === 1 ? 'it' : 'them'}</summary>
					<pre class="mt-2 overflow-auto font-mono text-xs whitespace-pre-wrap">{told}</pre>
				</details>
			{/if}
		</div>
	{/if}
	{#if refused}
		<p class="text-destructive text-sm">{refused}</p>
	{:else if found && found.length === 0}
		<p class="text-muted-foreground p-4 text-center text-sm">{from === 'aws' ? `No running instances ${aws.region.trim() ? `in ${aws.region.trim()}` : 'in any region'}${aws.tag.trim() ? ` with the tag ${aws.tag.trim()}` : ''}.` : 'Tailscale has no Linux machines.'}</p>
	{:else if found}
		{#if found.length > 8 || regions.length > 1}
			<div class="flex flex-wrap items-center gap-3">
				{#if regions.length > 1}
					<select class="{selectField} h-8" aria-label="AWS region" bind:value={region}>
						<option value="">All regions ({found.length})</option>
						{#each regions as name (name)}<option value={name}>{name} ({found.filter((each) => each.region === name).length})</option>{/each}
					</select>
				{/if}
				{#if found.length > 8}<Input class="h-8 w-64" placeholder="Search" aria-label="Find a machine to add" bind:value={search} />{/if}
			</div>
		{/if}
		<div class="bg-background max-h-80 overflow-auto rounded-md border">
			<table class="w-full text-sm">
				<thead class="bg-background text-muted-foreground sticky top-0 text-left text-xs">
					<tr class="border-b">
						<th class="w-8 py-1.5 pl-3"><input type="checkbox" checked={addable.length > 0 && addable.every((each) => ticked[each.name])} onchange={tickAll} aria-label="Tick every machine that is online and not in the fleet" /></th>
						<th class="py-1.5 font-medium">Machine</th>
						<th class="py-1.5 font-medium">Address</th>
						{#if from === 'aws'}<th class="py-1.5 font-medium">Region</th>{/if}
						<th class="py-1.5 font-medium">{from === 'aws' ? 'Instance' : 'Tailscale tags'}</th>
						<th></th>
					</tr>
				</thead>
				<tbody>
					{#each shown as each (each.name + each.where)}
						{@const has = held(each.name)}
						<tr class="border-b last:border-0 {has ? 'text-muted-foreground' : 'hover:bg-muted/40 cursor-pointer'}" onclick={() => !has && (ticked[each.name] = !ticked[each.name])}>
							<td class="py-1.5 pl-3" onclick={(event) => event.stopPropagation()}>{#if !has}<input type="checkbox" bind:checked={ticked[each.name]} aria-label="Tick {each.name}" />{/if}</td>
							<td class="py-1 pr-3 font-mono whitespace-nowrap">
								<span class="mr-1.5 inline-block size-1.5 rounded-full {each.offline ? 'bg-muted-foreground/40' : 'bg-good'}" title={each.offline ? 'offline' : 'online'}></span>{each.name}
							</td>
							<td class="py-1 pr-3 font-mono text-xs">{each.where}</td>
							{#if from === 'aws'}<td class="py-1.5 pr-3 text-xs whitespace-nowrap">{each.region}</td>{/if}
							<td class="text-muted-foreground py-1.5 pr-3 font-mono text-xs">{each.tags.join(' ')}</td>
							<td class="text-muted-foreground py-1.5 pr-3 text-right text-xs whitespace-nowrap">{has ? `already in ${has.group}` : each.offline ? 'offline' : ''}</td>
						</tr>
					{:else}
						<tr><td colspan={6} class="text-muted-foreground p-4 text-center">No machine matches.</td></tr>
					{/each}
				</tbody>
			</table>
		</div>
		<div class="flex flex-wrap items-center gap-3">
			<Button disabled={config.busy || chosen.length === 0 || !!wrong} onclick={() => add(chosen)}>
				{chosen.length ? `Add ${chosen.length} ${chosen.length === 1 ? 'machine' : 'machines'}` : 'Add selected'}
			</Button>
			<span class="text-xs {wrong ? 'text-destructive' : 'text-muted-foreground'}">{wrong ? wrong : fresh ? `${fresh} of ${found.length} not in the fleet yet.` : 'All of these are in the fleet already.'}</span>
			<Button class="ml-auto" size="sm" variant="outline" disabled={listing} onclick={list}>{listing ? 'Looking…' : 'Look again'}</Button>
		</div>
	{:else}
		<p class="text-muted-foreground p-4 text-center text-sm">Looking in {from === 'aws' && !aws.region.trim() ? 'every AWS region' : source}…</p>
	{/if}
	{#if missed.length}
		<p class="text-muted-foreground text-xs">AWS did not answer for {missed.join(', ')}, so machines there are not listed.</p>
	{/if}
	{#if from === 'aws'}
		<details class="border-t pt-4 text-sm" open={!!refused}>
			<summary class="text-muted-foreground hover:text-foreground w-fit cursor-pointer">More options</summary>
			<form
				class="grid gap-4 pt-4"
				onsubmit={(event) => {
					event.preventDefault();
					void list();
				}}
			>
				<div class="flex flex-wrap gap-4">
					<Field label="Look only in this region" id="aws-region"><Input id="aws-region" class="w-52 font-mono" placeholder="every region" bind:value={aws.region} /></Field>
					<Field label="Only instances with this tag" id="aws-tag"><Input id="aws-tag" class="w-52 font-mono" placeholder="env=prod" bind:value={aws.tag} /></Field>
				</div>
				<label class="flex items-center gap-2"><input type="checkbox" bind:checked={aws.private} />Use private addresses: the deploy runs from inside the same network</label>
				<div><Button size="sm" variant="outline" type="submit" disabled={listing}>{listing ? 'Looking…' : 'Look again'}</Button></div>
			</form>
		</details>
	{/if}
</div>
