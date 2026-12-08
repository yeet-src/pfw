<script lang="ts">
	import LockIcon from '@lucide/svelte/icons/lock';
	import RadarIcon from '@lucide/svelte/icons/radar';
	import ShieldIcon from '@lucide/svelte/icons/shield-check';
	import { fleet } from '#lib/fleet.svelte.js';

	// With several firewalls: all of them at once, or one.
	const tabs = $derived([{ name: null as string | null, label: 'All firewalls' }, ...fleet.firewalls.map(({ name }) => ({ name, label: name }))]);
	const dot = (name: string | null) => {
		const firewall = fleet.firewalls.find((each) => each.name === name);
		if (!firewall) return null;
		return firewall.unreachable || firewall.status?.running === false ? 'bg-destructive' : firewall.status?.shadow ? 'bg-shadow' : firewall.status ? 'bg-good' : 'bg-muted-foreground';
	};
</script>

<header class="flex flex-wrap items-center gap-x-5 gap-y-3">
	<div class="flex items-center gap-2.5">
		<span class="bg-primary text-primary-foreground grid size-9 place-items-center rounded-lg"><ShieldIcon class="size-5" /></span>
		<h1 class="text-base font-semibold tracking-tight">pfw</h1>
	</div>

	<nav class="bg-muted flex flex-wrap gap-1 rounded-lg p-1" aria-label="Views">
		{#each fleet.several ? tabs : [{ name: null, label: 'Firewall' }] as tab (tab.name)}
			{@const current = fleet.chosen === tab.name || !fleet.several}
				<button
					type="button"
					aria-current={current ? 'page' : undefined}
					class="flex items-center gap-1.5 rounded-md px-3 py-1 text-sm font-medium transition-colors {current
						? 'bg-background text-foreground shadow-xs'
						: 'text-muted-foreground hover:text-foreground'} {tab.name === null ? '' : 'font-mono'}"
					onclick={() => (fleet.chosen = tab.name)}
				>
					{#if dot(tab.name)}<span class="size-2 rounded-full {dot(tab.name)}"></span>{/if}{tab.label}
				</button>
		{/each}
	</nav>

	<!-- What is arriving that nothing in place stops, on the firewalls chosen beside it. -->
	<button
		type="button"
		aria-pressed={fleet.census}
		class="flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors {fleet.census
			? 'border-primary bg-primary text-primary-foreground'
			: 'text-muted-foreground hover:text-foreground hover:bg-muted'}"
		onclick={() => (fleet.census = !fleet.census)}
	>
		<RadarIcon class="size-4" />Census
	</button>

	{#if fleet.immutable}
		<span
			class="border-caution/50 bg-caution/10 ml-auto flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium"
			title="Immutable mode: this page changes nothing. A change to a firewall is a commit in the fleet's repository, deployed."
		>
			<LockIcon class="size-3.5" />Immutable
		</span>
	{/if}
</header>
