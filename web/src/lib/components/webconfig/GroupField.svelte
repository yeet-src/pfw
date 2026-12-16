<script lang="ts">
	// The group a machine is added to: one there is, or a new one named here.
	// `pfw hosts add` makes a group it does not know, so a name is all it takes.
	import { untrack } from 'svelte';
	import Field from '#lib/components/webconfig/Field.svelte';
	import { Input } from '#lib/components/ui/input/index.js';
	import { groupWrong, selectField } from '#lib/webconfig/config.svelte.js';

	let { id, groups, value = $bindable() }: { id: string; groups: string[]; value: string } = $props();

	const NEW = '+new';
	let making = $state(false);
	// Looked at when the list changes, and not as a name is typed: one on its
	// way to web2 is not the group web. With none chosen it is the first, and
	// one just made is in the list now.
	$effect(() => {
		const listed = groups;
		untrack(() => {
			if (!listed.length) making = true;
			else if (listed.includes(value)) making = false;
			else if (!making) value = listed[0];
		});
	});

	function choose(event: Event & { currentTarget: HTMLSelectElement }) {
		making = event.currentTarget.value === NEW;
		value = making ? '' : event.currentTarget.value;
	}

	// Ansible names a group as a variable. What people type for a space is made
	// what it allows; what cannot be guessed is said.
	const wrong = $derived(making && value ? groupWrong(value) : '');
</script>

<Field
	class="max-w-sm"
	label="Group"
	{id}
	help={making
		? 'A new group starts with no policy. Choose one under Policies next.'
		: 'Machines in a group run the same policy.'}
>
	<div class="flex flex-wrap gap-2">
		{#if groups.length}
			<select {id} class={selectField} value={making ? NEW : value} onchange={choose}>
				{#each groups as name (name)}<option value={name}>{name}</option>{/each}
				<option value={NEW}>+ Create a group</option>
			</select>
		{/if}
		{#if making}
			<Input
				id={groups.length ? `${id}-new` : id}
				class="w-44"
				placeholder="web"
				aria-label="The new group's name"
				aria-invalid={!!wrong}
				required
				autofocus={groups.length > 0}
				bind:value={() => value, (typed) => (value = typed.replace(/[\s.-]/g, '_'))}
			/>
		{/if}
	</div>
	{#if wrong}<p class="text-destructive text-xs">{wrong}</p>{/if}
</Field>
