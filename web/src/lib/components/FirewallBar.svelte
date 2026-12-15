<script lang="ts">
	import UndoIcon from '@lucide/svelte/icons/undo-2';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import EnforceDialog from '#lib/components/EnforceDialog.svelte';
	import { confirm } from '#lib/confirm.svelte.js';
	import { fleet } from '#lib/fleet.svelte.js';
	import type { Firewall } from '#lib/firewall.svelte.js';
	import { duration, splitName } from '#lib/format.js';

	// One firewall's state, and the switches that are the whole firewall's.
	let { firewall }: { firewall: Firewall } = $props();

	const status = $derived(firewall.status);
	let enforcing = $state(false);

	const health = $derived.by(() => {
		if (firewall.unreachable && !status) return { dot: 'bg-destructive', text: 'unreachable' };
		if (!status) return { dot: 'bg-muted-foreground', text: 'asking…' };
		if (!status.running) return { dot: 'bg-destructive', text: 'down' };
		return { dot: status.waiting?.length ? 'bg-destructive' : 'bg-good', text: `up ${duration(fleet.now - (status.started_at ?? fleet.now))}` };
	});

	function shadow() {
		confirm({
			title: `Turn shadow mode on${fleet.several ? ` for ${firewall.name}` : ''}?`,
			description: 'Every policy goes on deciding and counting, and nothing is blocked until you enforce again.',
			action: 'Stop blocking',
			destructive: true,
			run: () => firewall.run('Shadow mode on: nothing is blocked', (ctl) => ctl.shadow())
		});
	}

	function rollback() {
		const back = status?.previous?.map((p) => splitName(p.name).source).join(', ');
		confirm({
			title: status?.trial ? 'Undo the change on trial?' : `Roll back${fleet.several ? ` ${firewall.name}` : ''}?`,
			description: status?.trial
				? 'The firewall goes back to what it was before the trial began.'
				: back
					? `The firewall goes back to the policies before the last change: ${back}.`
					: 'The firewall goes back to the policies before the last change.',
			action: 'Roll back',
			destructive: true,
			run: () => firewall.run('Rolled back', (ctl) => ctl.rollback())
		});
	}
</script>

<div class="flex flex-wrap items-center gap-x-4 gap-y-3">
	<p class="flex items-center gap-2 text-sm">
		<span class="size-2 rounded-full {health.dot}"></span>
		{#if fleet.several}<span class="font-mono font-medium">{firewall.name}</span>{/if}
		<span class="text-muted-foreground">{health.text}</span>
	</p>

	{#if status}
		<div class="flex flex-wrap items-center gap-1.5">
			<span class="text-muted-foreground text-xs">on</span>
			{#each status.interfaces as iface (iface.index)}
				<Badge variant="secondary" class="font-mono">{iface.name}</Badge>
			{:else}
				<Badge variant="destructive">no interface: nothing is filtered</Badge>
			{/each}
			{#each status.waiting ?? [] as iface (iface.name)}
				<Badge variant="destructive" title={iface.reason}>{iface.name} is not protected</Badge>
			{/each}
		</div>

		<div class="ml-auto flex flex-wrap items-center gap-2">
			{#if status.shadow}
				<Badge class="bg-shadow/15 text-foreground"><span class="bg-shadow size-2 rounded-full"></span>shadow mode: nothing is blocked</Badge>
				{#if !firewall.immutable}<Button size="sm" disabled={firewall.busy} onclick={() => (enforcing = true)}>Enforce…</Button>{/if}
			{:else}
				<Badge class="bg-good/15 text-foreground"><span class="bg-good size-2 rounded-full"></span>enforcing</Badge>
				{#if !firewall.immutable}<Button size="sm" variant="outline" disabled={firewall.busy} onclick={shadow}>Shadow mode</Button>{/if}
			{/if}
			{#if !firewall.immutable}<Button size="sm" variant="outline" disabled={firewall.busy} onclick={rollback}><UndoIcon />Roll back</Button>{/if}
		</div>
	{/if}
</div>

<EnforceDialog bind:open={enforcing} targets={[firewall]} />
