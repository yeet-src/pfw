<script lang="ts">
	// The machines Tailscale or AWS knows, to add from: found by name, the
	// ones the fleet has not got first, each added with a click or several at
	// once. Both are asked with the command on the machine the server runs
	// on, with the access that command has there.
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { config, selectField, type Fleet } from '#lib/webconfig/config.svelte.js';

	let { fleet, from = 'tailscale' }: { fleet: Fleet; from?: 'tailscale' | 'aws' } = $props();
	const source = $derived(from === 'aws' ? 'AWS' : 'Tailscale');
	// AWS: which region, which instances, and which of their addresses.
	let aws = $state({ region: '', tag: '', private: false });

	const groups = $derived(fleet.groups.filter((group) => group.kind === 'group').map((group) => group.name));

	type Found = { name: string; where: string; offline: boolean; tags: string[] };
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
			found = (await config.api<{ found: Found[] }>('GET', asked)).found;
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
	const shown = $derived(
		(found ?? [])
			.filter((each) => {
				const words = search.toLowerCase().split(/\s+/).filter(Boolean);
				const text = `${each.name} ${each.where} ${each.tags.join(' ')}`.toLowerCase();
				return words.every((word) => text.includes(word));
			})
			.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, undefined, { numeric: true }))
	);
	const chosen = $derived(shown.filter((each) => ticked[each.name] && !held(each.name)).map((each) => each.name));
	const addable = $derived(shown.filter((each) => !held(each.name) && !each.offline));
	function tickAll() {
		const to = !addable.every((each) => ticked[each.name]);
		for (const each of addable) ticked[each.name] = to;
	}

	// What an import from AWS said: what it worked out for each machine.
	let told = $state('');
	async function add(names: string[]) {
		told = '';
		const done = names.length === 1 ? `${names[0]} is in the fleet` : `${names.length} machines are in the fleet`;
		const said = (answer: { said?: string }) => {
			if (from === 'aws') told = answer.said ?? '';
			return done;
		};
		const ok = await config.act(said, '/api/hosts/import', {
			names,
			from,
			region: aws.region.trim(),
			private: aws.private,
			tag: from === 'aws' ? aws.tag.trim() : '',
			user: take.user.trim(),
			group: take.group || groups[0]
		});
		if (ok) ticked = {};
	}
</script>

<div class="bg-muted/40 grid gap-2 rounded-lg border p-3">
	{#if from === 'aws'}
		<form
			class="flex flex-wrap items-center gap-2"
			onsubmit={(event) => {
				event.preventDefault();
				void list();
			}}
		>
			<span class="text-muted-foreground text-sm">Running EC2 instances in</span>
			<Input class="h-8 w-40 font-mono" placeholder="region" title="Empty is the region the aws command is set to." aria-label="AWS region" bind:value={aws.region} />
			<span class="text-muted-foreground text-sm">tagged</span>
			<Input class="h-8 w-44 font-mono" placeholder="KEY=VALUE" title="Only instances with this tag. Empty is all of them." aria-label="AWS tag" bind:value={aws.tag} />
			<label class="flex items-center gap-1.5 text-sm" title="Use each instance's private address, for a deploy from inside the network">
				<input type="checkbox" bind:checked={aws.private} />private addresses
			</label>
			<Button size="sm" variant="outline" type="submit" disabled={listing}>List</Button>
		</form>
	{/if}
	<div class="flex flex-wrap items-center gap-2">
		<Input class="h-8 w-56" placeholder="find by name, address, tag…" aria-label="Find a machine to add" bind:value={search} />
		<span class="text-muted-foreground text-sm">add as</span>
		<Input class="h-8 w-32 font-mono" placeholder="user" title="The user a deploy logs in as on the machine. Empty is your own." aria-label="The user a deploy logs in as" bind:value={take.user} />
		<span class="text-muted-foreground text-sm">in</span>
		<select class="{selectField} h-8" value={take.group || groups[0]} onchange={(event) => (take.group = event.currentTarget.value)} aria-label="Group">
			{#each groups as name (name)}<option value={name}>{name}</option>{/each}
		</select>
		<Button class="ml-auto" size="sm" variant="ghost" disabled={listing} onclick={list}>{listing ? `Asking ${source}…` : 'Ask again'}</Button>
		<Button size="sm" disabled={config.busy || chosen.length === 0} onclick={() => add(chosen)}>Add {chosen.length || ''} ticked</Button>
	</div>
	{#if told}
		<pre class="bg-background overflow-auto rounded-md border px-3 py-2 font-mono text-xs whitespace-pre-wrap">{told}</pre>
	{/if}
	{#if refused}
		<p class="text-destructive text-sm">{refused}</p>
	{:else if found && found.length === 0}
		<p class="text-muted-foreground p-4 text-center text-sm">{from === 'aws' ? 'AWS lists no running instances there.' : 'Tailscale lists no Linux machines.'}</p>
	{:else if found}
		<div class="bg-background max-h-80 overflow-auto rounded-md border">
			<table class="w-full text-sm">
				<thead class="bg-background text-muted-foreground sticky top-0 text-left text-xs">
					<tr class="border-b">
						<th class="w-8 py-1.5 pl-3"><input type="checkbox" checked={addable.length > 0 && addable.every((each) => ticked[each.name])} onchange={tickAll} aria-label="Tick every machine that is online and not in the fleet" /></th>
						<th class="py-1.5 font-medium">Machine</th>
						<th class="py-1.5 font-medium">Address</th>
						<th class="py-1.5 font-medium">{from === 'aws' ? 'Instance' : 'Tailscale tags'}</th>
						<th></th>
					</tr>
				</thead>
				<tbody>
					{#each shown as each (each.name + each.where)}
						{@const has = held(each.name)}
						<tr class="border-b last:border-0 {has || each.offline ? 'text-muted-foreground' : ''}">
							<td class="py-1 pl-3">{#if !has}<input type="checkbox" bind:checked={ticked[each.name]} aria-label="Tick {each.name}" />{/if}</td>
							<td class="py-1 pr-3 font-mono whitespace-nowrap">
								<span class="mr-1.5 inline-block size-1.5 rounded-full {each.offline ? 'bg-muted-foreground/40' : 'bg-good'}" title={each.offline ? 'offline' : 'online'}></span>{each.name}
							</td>
							<td class="py-1 pr-3 font-mono text-xs">{each.where}</td>
							<td class="py-1 pr-3">{#each each.tags as name (name)}<span class="bg-muted mr-1 rounded px-1.5 py-0.5 font-mono text-xs">{name}</span>{/each}</td>
							<td class="py-1 pr-2 text-right whitespace-nowrap">
								{#if has}
									<Badge class="bg-good/15 text-foreground">in {has.group}</Badge>
								{:else}
									<Button size="xs" variant="outline" disabled={config.busy} onclick={() => add([each.name])}>{each.offline ? 'Add, offline' : 'Add'}</Button>
								{/if}
							</td>
						</tr>
					{:else}
						<tr><td colspan={5} class="text-muted-foreground p-4 text-center">No machine matches.</td></tr>
					{/each}
				</tbody>
			</table>
		</div>
		<p class="text-muted-foreground text-xs">
			{found.filter((each) => !held(each.name)).length} of {found.length} are not in the fleet. Each machine's SSH host key is fetched as it is added: check it is the one you expect.
		</p>
	{:else}
		<p class="text-muted-foreground p-4 text-center text-sm">Asking {source}…</p>
	{/if}
</div>
