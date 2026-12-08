<script lang="ts">
	import TimerIcon from '@lucide/svelte/icons/timer';
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { fleet } from '#lib/fleet.svelte.js';
	import type { Firewall } from '#lib/firewall.svelte.js';
	import { duration } from '#lib/format.js';

	let { firewall }: { firewall: Firewall } = $props();

	const status = $derived(firewall.status);
	const keep = () => firewall.run('Confirmed: it stays', (ctl) => ctl.confirm()).catch(() => {});
	const undo = () => firewall.run('Rolled back the trial', (ctl) => ctl.rollback()).catch(() => {});
</script>

{#if status?.trial}
	<Alert.Root class="border-caution/50 bg-caution/10">
		<TimerIcon />
		<Alert.Title>A change is on trial: undone in {duration(status.trial.until - fleet.now)}</Alert.Title>
		<Alert.Description class="flex flex-wrap items-center justify-between gap-3">
			<span>Check that what should get through still does. {firewall.immutable ? 'The deploy keeps it once the machine passes its checks, or it goes back by itself.' : 'Keep it, or it goes back by itself.'}</span>
			<span class="flex gap-2 {firewall.immutable ? 'hidden' : ''}">
				<Button size="sm" disabled={firewall.busy} onclick={keep}>Keep it</Button>
				<Button size="sm" variant="outline" disabled={firewall.busy} onclick={undo}>Undo now</Button>
			</span>
		</Alert.Description>
	</Alert.Root>
{:else if status?.lapsed_at}
	<Alert.Root>
		<TimerIcon />
		<Alert.Title>The last trial was not confirmed</Alert.Title>
		<Alert.Description>The firewall went back {duration(fleet.now - status.lapsed_at)} ago.</Alert.Description>
	</Alert.Root>
{/if}
