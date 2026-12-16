<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import GroupEditor from '#lib/components/webconfig/GroupEditor.svelte';
	import { config, groupWrong, hasPolicy, type Fleet } from '#lib/webconfig/config.svelte.js';

	let { fleet }: { fleet: Fleet } = $props();

	// What every machine runs unless its group says otherwise.
	const all = $derived(fleet.groups.find((group) => group.name === 'all'));
	const listed = $derived(fleet.groups.filter((group) => group.name !== 'all'));

	const group = $derived(listed.find((each) => each.name === config.group) ?? listed[0]);

	// A new group starts in shadow mode, as the menus make it.
	let making = $state(false);
	let naming = $state('');
	async function make(event: SubmitEvent) {
		event.preventDefault();
		const name = naming.trim();
		if (!name) return;
		if (await config.act(`${name} is a group in shadow mode`, '/api/group', { name, settings: { shadow: 'true' } })) {
			config.group = name;
			naming = '';
			making = false;
		}
	}
</script>

<p class="text-muted-foreground text-sm">Choose the policy each group of machines runs. A machine is in one group, chosen when you add it, and the group's settings apply to all of it.</p>

<div class="grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)]">
	<div class="grid h-fit gap-1">
		<p class="text-muted-foreground px-3 pb-1 text-xs font-medium">Groups</p>
		{#each listed as each (each.name)}
			{@const count = fleet.machines.filter((machine) => machine.group === each.name || machine.tags.includes(each.name)).length}
			<button
				type="button"
				aria-current={group?.name === each.name ? 'page' : undefined}
				class="flex items-baseline justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors {group?.name === each.name
					? 'bg-muted font-medium'
					: 'text-muted-foreground hover:text-foreground'}"
				onclick={() => (config.group = each.name)}
			>
				<span class="truncate">{each.name}</span>
				{#if count && each.kind === 'group' && !hasPolicy(each) && !hasPolicy(all)}
					<span class="text-caution shrink-0 text-xs font-normal">no policy</span>
				{:else}
					<span class="text-muted-foreground shrink-0 text-xs font-normal">{each.kind === 'tag' ? 'tag, ' : ''}{count} {count === 1 ? 'machine' : 'machines'}</span>
				{/if}
			</button>
		{/each}
		{#if making}
			<form class="mt-1 flex gap-2" onsubmit={make}>
				<Input class="h-8" placeholder="web" aria-label="A new group's name" autofocus bind:value={() => naming, (typed) => (naming = typed.replace(/[\s.-]/g, '_'))} />
				<Button size="sm" type="submit" disabled={config.busy || !!groupWrong(naming)}>Add</Button>
			</form>
			{#if naming && groupWrong(naming)}<p class="text-destructive text-xs">{groupWrong(naming)}</p>{/if}
		{:else}
			<Button class="justify-start" size="sm" variant="outline" onclick={() => (making = true)}>+ New group</Button>
		{/if}
	</div>

	{#if group}
		<!-- Keyed: what was typed for one group is not carried to the next, and
		     a group read again after a save is drawn from what was read. -->
		{#key `${group.name}\n${JSON.stringify(group)}`}
			<GroupEditor {group} {all} policies={fleet.policies} machines={fleet.machines.filter((machine) => machine.group === group.name || machine.tags.includes(group.name))} />
		{/key}
	{:else}
		<p class="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">No groups yet. A group is a set of machines that run the same policy.</p>
	{/if}
</div>
