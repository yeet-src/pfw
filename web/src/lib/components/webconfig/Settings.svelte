<script lang="ts">
	// What is set up once and then left: kept out of the way of the machines,
	// the groups and the deploy, which are the work.
	import ControlPage from '#lib/components/webconfig/ControlPage.svelte';
	import Github from '#lib/components/webconfig/Github.svelte';
	import Remotes from '#lib/components/webconfig/Remotes.svelte';
	import Tools from '#lib/components/webconfig/Tools.svelte';
	import type { Fleet } from '#lib/webconfig/config.svelte.js';

	let { fleet }: { fleet: Fleet } = $props();

	const PAGES = $derived([
		{ id: 'remotes', label: 'Remotes', says: fleet.remotes.length ? fleet.remotes.map((remote) => remote.name).join(', ') : 'none' },
		{ id: 'github', label: 'GitHub', says: fleet.origin ? 'repository set' : 'not set up' },
		{ id: 'control', label: 'Control page', says: fleet.control || 'off' },
		{ id: 'tools', label: 'Tools', says: '' }
	] as const);
	let page = $state<'remotes' | 'github' | 'control' | 'tools'>('remotes');
</script>

<div class="grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)]">
	<nav class="grid h-fit gap-1" aria-label="Settings">
		{#each PAGES as each (each.id)}
			<button
				type="button"
				aria-current={page === each.id ? 'page' : undefined}
				class="flex items-baseline justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors {page === each.id ? 'bg-muted font-medium' : 'text-muted-foreground hover:text-foreground'}"
				onclick={() => (page = each.id)}
			>
				{each.label}
				<span class="text-muted-foreground truncate text-xs font-normal">{each.says}</span>
			</button>
		{/each}
	</nav>
	{#if page === 'remotes'}<Remotes {fleet} />{:else if page === 'github'}<Github {fleet} />{:else if page === 'control'}<ControlPage {fleet} />{:else}<Tools />{/if}
</div>
