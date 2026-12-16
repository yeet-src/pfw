<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import Logo from '#lib/components/Logo.svelte';
	import UnplugIcon from '@lucide/svelte/icons/unplug';
	import Deploy from '#lib/components/webconfig/Deploy.svelte';
	import Groups from '#lib/components/webconfig/Groups.svelte';
	import Machines from '#lib/components/webconfig/Machines.svelte';
	import Version from '#lib/components/webconfig/Version.svelte';
	import Tools from '#lib/components/webconfig/Tools.svelte';
	import Settings from '#lib/components/webconfig/Settings.svelte';
	import { config } from '#lib/webconfig/config.svelte.js';

	// The work, in the order it is done, and then what is set up once.
	const TABS = [
		['machines', 'Machines'],
		['groups', 'Groups'],
		['deploy', 'Deploy'],
		['settings', 'Settings']
	] as const;

	$effect(() => config.start());

	const fleet = $derived(config.fleet);
	const changes = $derived(fleet?.changed.length ?? 0);
</script>

<main class="mx-auto grid max-w-5xl gap-6 p-4 sm:p-6">
	<header class="flex flex-wrap items-center gap-x-5 gap-y-3">
		<Logo />

		<nav class="bg-muted flex flex-wrap gap-1 rounded-lg p-1" aria-label="Menus">
			{#each TABS as [id, label] (id)}
				<button
					type="button"
					aria-current={config.tab === id ? 'page' : undefined}
					class="flex items-center gap-1.5 rounded-md px-3 py-1 text-sm font-medium transition-colors {config.tab === id
						? 'bg-background text-foreground shadow-xs'
						: 'text-muted-foreground hover:text-foreground'}"
					onclick={() => (config.tab = id)}
				>
					{label}
					{#if id === 'deploy' && fleet?.changed.length}
						<span class="bg-caution/25 rounded-full px-1.5 text-xs tabular-nums">{fleet.changed.length}</span>
					{/if}
				</button>
			{/each}
		</nav>

		{#if fleet}
			<span
				class="text-muted-foreground ml-auto min-w-0 truncate text-sm"
				title="{fleet.dir}, on {fleet.branch || 'no branch'}{fleet.commit ? ` at ${fleet.commit}` : ''}"
			>
				<span class="text-foreground font-medium">{fleet.dir.split('/').at(-1)}</span>{fleet.version ? ` · pfw ${fleet.version}` : ''}
			</span>
		{/if}
	</header>

	{#if fleet}
		<Tools missing />
		<Version {fleet} />
		<!-- What was changed here does nothing until it is committed and deployed: said wherever it was changed. -->
		{#if changes && config.tab !== 'deploy'}
			<div class="bg-caution/10 border-caution/40 flex flex-wrap items-center gap-3 rounded-lg border px-4 py-2.5 text-sm">
				<span>You have changes that are not deployed yet.</span>
				<Button class="ml-auto" size="sm" onclick={() => (config.tab = 'deploy')}>Review and deploy</Button>
			</div>
		{/if}
	{/if}

	{#if config.unreachable}
		<Alert.Root variant="destructive">
			<UnplugIcon />
			<Alert.Title>The fleet could not be read</Alert.Title>
			<Alert.Description>{config.unreachable}</Alert.Description>
		</Alert.Root>
	{:else if !fleet}
		<Skeleton class="h-48 rounded-xl" />
	{:else if config.tab === 'machines'}
		<Machines {fleet} />
	{:else if config.tab === 'groups'}
		<Groups {fleet} />
	{:else if config.tab === 'settings'}
		<Settings {fleet} />
	{:else}
		<Deploy {fleet} />
	{/if}

	<!-- Every policy there is to choose, for the fields that take one. -->
	<datalist id="policies">
		{#each fleet?.policies ?? [] as policy (policy.name)}<option value={policy.name}>{policy.description}</option>{/each}
	</datalist>
</main>
