<script lang="ts">
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import UnplugIcon from '@lucide/svelte/icons/unplug';
	import FirewallBar from '#lib/components/FirewallBar.svelte';
	import FleetView from '#lib/components/FleetView.svelte';
	import Header from '#lib/components/Header.svelte';
	import Interfaces from '#lib/components/Interfaces.svelte';
	import Knobs from '#lib/components/Knobs.svelte';
	import Census from '#lib/components/Census.svelte';
	import Offenders from '#lib/components/Offenders.svelte';
	import Policies from '#lib/components/Policies.svelte';
	import Rules from '#lib/components/Rules.svelte';
	import Tiles from '#lib/components/Tiles.svelte';
	import Traffic from '#lib/components/Traffic.svelte';
	import Trial from '#lib/components/Trial.svelte';
	import { fleet } from '#lib/fleet.svelte.js';

	$effect(() => fleet.start());

	const firewall = $derived(fleet.selected);
</script>

<main class="mx-auto grid max-w-6xl gap-5 p-4 sm:p-6">
	<Header />

	{#if fleet.census}
		<Census firewalls={firewall ? [firewall] : fleet.firewalls} />
	{:else if firewall}
		<!-- Keyed: what was typed for one firewall is not carried to the next. -->
		{#key firewall.path}
			<FirewallBar {firewall} />

			{#if firewall.unreachable}
				<Alert.Root variant="destructive">
					<UnplugIcon />
					<Alert.Title>{firewall.unreachable}</Alert.Title>
					<Alert.Description>
						{firewall.status ? 'What is shown is the last answer. Asking again every two seconds.' : 'Is the service up, and is its host signed in to yeet? Asking again every two seconds.'}
					</Alert.Description>
				</Alert.Root>
			{/if}

			{#if firewall.status}
				<Trial {firewall} />
				<Tiles firewalls={[firewall]} />
				<Traffic firewalls={[firewall]} />
				<Offenders firewalls={[firewall]} />
				<Policies {firewall} />
				<Rules {firewall} />
				<div class="grid gap-5 lg:grid-cols-2">
					<Knobs {firewall} />
					<Interfaces {firewall} />
				</div>
			{:else if !firewall.unreachable}
				<div class="grid grid-cols-2 gap-4 lg:grid-cols-4">
					{#each [1, 2, 3, 4] as tile (tile)}<Skeleton class="h-32 rounded-xl" />{/each}
				</div>
				<Skeleton class="h-48 rounded-xl" />
			{/if}
		{/key}
	{:else if fleet.several}
		<FleetView />
	{:else}
		<Skeleton class="h-48 rounded-xl" />
	{/if}
</main>
