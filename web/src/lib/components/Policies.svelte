<script lang="ts">
	import PlusIcon from '@lucide/svelte/icons/plus';
	import XIcon from '@lucide/svelte/icons/x';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import ApplyDialog from '#lib/components/ApplyDialog.svelte';
	import { confirm } from '#lib/confirm.svelte.js';
	import type { PolicyInPlace } from '#lib/ctl.js';
	import { fleet } from '#lib/fleet.svelte.js';
	import type { Firewall } from '#lib/firewall.svelte.js';
	import { duration, splitName } from '#lib/format.js';

	let { firewall }: { firewall: Firewall } = $props();

	const policies = $derived(firewall.status?.policies ?? []);
	let applying = $state(false);

	const KIND = { default: 'bg-pass/15', first: 'bg-caution/20', route: 'bg-scan/15' };
	const named = (policy: PolicyInPlace) => policy.rules?.filter((rule) => rule !== '-') ?? [];

	// "10.1.0.0/16 tcp/22 on eth0", as status says a route, is `10.1.0.0/16,tcp/22,if=eth0`.
	const spec = (policy: PolicyInPlace) =>
		policy.place === 'route' ? policy.at.replace(/(^| )on (\S+)$/, '$1if=$2').split(' ').join(',') : policy.place;

	// The chain run first is cleared whole; a route by the word that names it.
	function clear(policy: PolicyInPlace) {
		const { source } = splitName(policy.name);
		const whole = policy.place === 'first';
		confirm({
			title: whole ? 'Clear the chain run first?' : `Clear ${source}?`,
			description:
				policy.place === 'default'
					? 'Packets no route claims will pass undecided.'
					: whole
						? 'Every policy in the chain is removed, not this one alone.'
						: `Packets for ${policy.at} go to the default policy instead.`,
			action: 'Clear',
			destructive: true,
			run: () => firewall.run(`Cleared ${whole ? 'the chain run first' : source}`, (ctl) => ctl.clear(spec(policy)))
		});
	}

	function clearAll() {
		confirm({
			title: 'Clear every policy?',
			description: 'The firewall stops deciding: everything passes until a policy is applied again.',
			action: 'Clear everything',
			destructive: true,
			run: () => firewall.run('Cleared: passing everything', (ctl) => ctl.clear())
		});
	}
</script>

<Card.Root>
	<Card.Header>
		<Card.Title>Policies in place</Card.Title>
		<Card.Description>The default decides every packet no route claims. The chain run first sees every packet before its own policy.</Card.Description>
		<Card.Action class="flex gap-2 {firewall.immutable ? 'hidden' : ''}">
			{#if policies.length > 1}
				<Button size="sm" variant="ghost" disabled={firewall.busy} onclick={clearAll}>Clear all</Button>
			{/if}
			<Button size="sm" disabled={firewall.busy} onclick={() => (applying = true)}><PlusIcon />Apply a policy</Button>
		</Card.Action>
	</Card.Header>
	<Card.Content>
		{#if policies.length === 0}
			<p class="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">No policy is in place: everything passes.</p>
		{:else}
			<Table.Root>
				<Table.Header>
					<Table.Row>
						<Table.Head>Place</Table.Head>
						<Table.Head>Policy</Table.Head>
						<Table.Head>Rules</Table.Head>
						<Table.Head class="text-right">Applied</Table.Head>
						<Table.Head class="w-10"></Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each policies as policy (policy.at)}
						{@const { source, rev } = splitName(policy.name)}
						<Table.Row>
							<Table.Cell><Badge class="text-foreground font-mono {KIND[policy.place]}">{policy.at}</Badge></Table.Cell>
							<Table.Cell class="font-mono text-xs">
								{source}{#if rev}<span class="text-muted-foreground"> @ {rev}</span>{/if}
							</Table.Cell>
							<Table.Cell>
								<span class="flex flex-wrap gap-1">
									{#each named(policy) as rule (rule)}
										<Badge variant="outline" class="font-mono">{rule}</Badge>
									{:else}
										<span class="text-muted-foreground text-xs">none named</span>
									{/each}
								</span>
							</Table.Cell>
							<Table.Cell class="text-muted-foreground text-right text-xs tabular-nums">
								{policy.applied_at ? `${duration(fleet.now - policy.applied_at)} ago` : ''}
							</Table.Cell>
							<Table.Cell>
								{#if !firewall.immutable}<Button size="icon-sm" variant="ghost" aria-label="Clear {source}" disabled={firewall.busy} onclick={() => clear(policy)}><XIcon /></Button>{/if}
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		{/if}
	</Card.Content>
</Card.Root>

<ApplyDialog bind:open={applying} targets={[firewall]} />
