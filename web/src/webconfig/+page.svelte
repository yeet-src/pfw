<script lang="ts">
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Skeleton } from '#lib/components/ui/skeleton/index.js';
	import ShieldIcon from '@lucide/svelte/icons/shield-check';
	import UnplugIcon from '@lucide/svelte/icons/unplug';
	import ControlPage from '#lib/components/webconfig/ControlPage.svelte';
	import Deploy from '#lib/components/webconfig/Deploy.svelte';
	import Github from '#lib/components/webconfig/Github.svelte';
	import Groups from '#lib/components/webconfig/Groups.svelte';
	import Machines from '#lib/components/webconfig/Machines.svelte';
	import Version from '#lib/components/webconfig/Version.svelte';
	import Tools from '#lib/components/webconfig/Tools.svelte';
	import Remotes from '#lib/components/webconfig/Remotes.svelte';
	import { config } from '#lib/webconfig/config.svelte.js';

	// The fleet's menus, as `pfw webconfig` serves them: one tab a menu.
	const TABS = [
		['machines', 'Machines'],
		['groups', 'Groups'],
		['remotes', 'Remotes'],
		['github', 'GitHub'],
		['control', 'Control page'],
		['deploy', 'Commit and deploy']
	] as const;

	$effect(() => config.start());

	const fleet = $derived(config.fleet);
</script>

<main class="mx-auto grid max-w-6xl gap-5 p-4 sm:p-6">
	<header class="flex flex-wrap items-center gap-x-5 gap-y-3">
		<div class="flex items-center gap-2.5">
			<span class="bg-primary text-primary-foreground grid size-9 place-items-center rounded-lg"><ShieldIcon class="size-5" /></span>
			<h1 class="text-base font-semibold tracking-tight">pfw</h1>
		</div>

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
			<span class="text-muted-foreground ml-auto min-w-0 truncate font-mono text-xs" title={fleet.dir}>
				{fleet.dir} · {fleet.version ? `pfw ${fleet.version}` : 'no pfw version'} · {fleet.branch || 'no branch'}{fleet.commit ? ` @ ${fleet.commit.split(' ')[0]}` : ''}
			</span>
		{/if}
	</header>

	{#if fleet}<Tools /><Version {fleet} />{/if}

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
	{:else if config.tab === 'remotes'}
		<Remotes {fleet} />
	{:else if config.tab === 'github'}
		<Github {fleet} />
	{:else if config.tab === 'control'}
		<ControlPage {fleet} />
	{:else}
		<Deploy {fleet} />
	{/if}

	<!-- Every policy there is to choose, for the fields that take one. -->
	<datalist id="policies">
		{#each fleet?.policies ?? [] as policy (policy.name)}<option value={policy.name}>{policy.description}</option>{/each}
	</datalist>
</main>
