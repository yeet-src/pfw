<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import GroupEditor from '#lib/components/webconfig/GroupEditor.svelte';
	import { config, type Fleet } from '#lib/webconfig/config.svelte.js';

	let { fleet }: { fleet: Fleet } = $props();

	// What every machine runs unless its group says otherwise.
	const all = $derived(fleet.groups.find((group) => group.name === 'all'));
	const listed = $derived(fleet.groups.filter((group) => group.name !== 'all'));

	let chosen = $state('');
	const group = $derived(listed.find((each) => each.name === chosen) ?? listed[0]);

	// A new group starts as one that only rehearses, as the menus make it.
	let naming = $state('');
	async function make(event: SubmitEvent) {
		event.preventDefault();
		const name = naming.trim();
		if (!name) return;
		if (await config.act(`${name} is a group that only rehearses`, '/api/group', { name, settings: { shadow: 'true' } })) {
			chosen = name;
			naming = '';
		}
	}
</script>

<div class="grid gap-5 lg:grid-cols-[14rem_minmax(0,1fr)]">
	<Card.Root class="h-fit min-w-0">
		<Card.Header>
			<Card.Title>Groups</Card.Title>
			<Card.Description>What the machines of each run. A tag can say so too, for the machines that have it.</Card.Description>
		</Card.Header>
		<Card.Content class="grid gap-1">
			{#each listed as each (each.name)}
				<button
					type="button"
					aria-current={group?.name === each.name ? 'page' : undefined}
					class="flex items-baseline justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-colors {group?.name === each.name
						? 'bg-muted font-medium'
						: 'text-muted-foreground hover:text-foreground'}"
					onclick={() => (chosen = each.name)}
				>
					<span class="truncate font-mono">{each.name}</span>
					<span class="text-muted-foreground shrink-0 text-xs" title="{each.kind}{each.file ? '' : ': its file says nothing yet'}">
						{fleet.machines.filter((machine) => machine.group === each.name || machine.tags.includes(each.name)).length}
						{each.kind === 'tag' ? 'tagged' : 'in it'}
					</span>
				</button>
			{/each}
			<form class="mt-2 flex gap-2" onsubmit={make}>
				<Input class="h-8 font-mono" placeholder="new group" aria-label="A new group's name" bind:value={naming} />
				<Button size="sm" type="submit" variant="outline" disabled={config.busy || !naming.trim()}>Add</Button>
			</form>
		</Card.Content>
	</Card.Root>

	{#if group}
		<!-- Keyed: what was typed for one group is not carried to the next, and
		     a group read again after a save is drawn from what was read. -->
		{#key `${group.name}\n${JSON.stringify(group)}`}
			<GroupEditor {group} {all} policies={fleet.policies} />
		{/key}
	{:else}
		<p class="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">No groups yet.</p>
	{/if}
</div>
