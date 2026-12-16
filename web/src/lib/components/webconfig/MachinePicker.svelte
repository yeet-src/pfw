<script lang="ts">
	// Which machines a plan or a deploy goes to: all of them, or the ones ticked,
	// under the group each is in. `limit` is what Ansible is told: their names, or
	// nothing for all. None ticked is not all, so `some` is kept beside it.
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import type { Fleet, Machine } from '#lib/webconfig/config.svelte.js';

	let { fleet, limit = $bindable(), some = $bindable() }: { fleet: Fleet; limit: string; some: boolean } = $props();

	const words = $derived(limit.split(',').map((word) => word.trim()).filter(Boolean));
	// A limit set elsewhere can name a group or a tag as well.
	const on = $derived(new Set(fleet.machines.filter((machine) => words.some((word) => word === machine.name || word === machine.group || machine.tags.includes(word))).map((machine) => machine.name)));
	const set = (names: Iterable<string>) => {
		const wanted = new Set(names);
		limit = fleet.machines.filter((machine) => wanted.has(machine.name)).map((machine) => machine.name).join(',');
	};
	const turn = (machines: Machine[], to: boolean) => {
		const names = new Set(on);
		for (const machine of machines) if (to) names.add(machine.name); else names.delete(machine.name);
		set(names);
	};

	let search = $state('');
	const shown = $derived(
		fleet.machines.filter((machine) => search.toLowerCase().split(/\s+/).filter(Boolean).every((word) => `${machine.name} ${machine.where} ${machine.group} ${machine.tags.join(' ')}`.toLowerCase().includes(word)))
	);
	const groups = $derived([...new Set(shown.map((machine) => machine.group))].sort().map((name) => ({ name, machines: shown.filter((machine) => machine.group === name) })));
	const tags = $derived([...new Set(fleet.machines.flatMap((machine) => machine.tags))].sort());
	const tagged = (tag: string) => fleet.machines.filter((machine) => machine.tags.includes(tag));

	function choose(to: boolean) {
		some = to;
		if (!to) limit = '';
	}
</script>

<fieldset class="grid gap-3">
	<legend class="mb-2 text-sm font-medium">Deploy to</legend>
	<label class="flex w-fit items-center gap-2.5 text-sm">
		<input type="radio" name="where" checked={!some} onchange={() => choose(false)} />
		All machines <span class="text-muted-foreground tabular-nums">({fleet.machines.length})</span>
	</label>
	<label class="flex w-fit items-center gap-2.5 text-sm">
		<input type="radio" name="where" checked={some} onchange={() => choose(true)} />
		Choose machines
		{#if some}<span class="text-muted-foreground tabular-nums">({on.size} of {fleet.machines.length} chosen)</span>{/if}
	</label>

	{#if some}
		<div class="ml-6 overflow-hidden rounded-lg border">
			{#if fleet.machines.length > 8 || tags.length}
				<div class="flex flex-wrap items-center gap-2 border-b p-2">
					{#if fleet.machines.length > 8}<Input class="h-8 w-56" placeholder="Search" aria-label="Find a machine" bind:value={search} />{/if}
					{#if tags.length}
						<span class="text-muted-foreground px-1 text-xs">Tagged</span>
						{#each tags as tag (tag)}
							{@const all = tagged(tag).every((machine) => on.has(machine.name))}
							<Button size="xs" type="button" variant={all ? 'secondary' : 'outline'} aria-pressed={all} onclick={() => turn(tagged(tag), !all)}>{tag} ({tagged(tag).length})</Button>
						{/each}
					{/if}
				</div>
			{/if}
			<div class="max-h-80 overflow-y-auto">
				{#each groups as group (group.name)}
					{@const ticked = group.machines.filter((machine) => on.has(machine.name)).length}
					<label class="bg-muted sticky top-0 z-10 flex items-center gap-2.5 border-b px-3 py-1.5 text-sm font-medium">
						<input
							type="checkbox"
							checked={ticked === group.machines.length}
							indeterminate={ticked > 0 && ticked < group.machines.length}
							onchange={(event) => turn(group.machines, event.currentTarget.checked)}
							aria-label="Every machine in {group.name}"
						/>
						{group.name}
						<span class="text-muted-foreground ml-auto text-xs font-normal tabular-nums">{group.machines.length} {group.machines.length === 1 ? 'machine' : 'machines'}</span>
					</label>
					{#each group.machines as machine (machine.name)}
						<label class="hover:bg-muted/40 flex items-center gap-2.5 border-b px-3 py-2 pl-8 text-sm last:border-0">
							<input type="checkbox" checked={on.has(machine.name)} onchange={(event) => turn([machine], event.currentTarget.checked)} />
							{machine.name}
							<span class="text-muted-foreground ml-auto truncate font-mono text-xs">{machine.where}</span>
						</label>
					{/each}
				{:else}
					<p class="text-muted-foreground p-4 text-center text-sm">No machine matches.</p>
				{/each}
			</div>
		</div>
	{/if}
</fieldset>
