<script lang="ts">
	import PlusIcon from '@lucide/svelte/icons/plus';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import ApplyDialog from '#lib/components/ApplyDialog.svelte';
	import EnforceDialog from '#lib/components/EnforceDialog.svelte';
	import Catalog from '#lib/components/Catalog.svelte';
	import Offenders from '#lib/components/Offenders.svelte';
	import Tiles from '#lib/components/Tiles.svelte';
	import Traffic from '#lib/components/Traffic.svelte';
	import { confirm } from '#lib/confirm.svelte.js';
	import { fleet } from '#lib/fleet.svelte.js';
	import type { Firewall } from '#lib/firewall.svelte.js';
	import { count, duration, splitName } from '#lib/format.js';

	// Every firewall at once: what they have counted together, each one's
	// state on a row, and the changes made to all of them.
	const firewalls = $derived(fleet.firewalls);
	const answering = $derived(firewalls.filter((firewall) => firewall.status?.running));
	const names = $derived(answering.map((firewall) => firewall.name).join(' and '));

	let applying = $state(false);
	let enforcing = $state(false);

	const blocked = (firewall: Firewall) => (firewall.status ? firewall.status.counters.dropped + firewall.status.counters.rsts : 0);

	function shadow() {
		confirm({
			title: `Turn shadow mode on for ${names}?`,
			description: 'Every policy on each of them goes on deciding and counting, and nothing is blocked until you enforce again.',
			action: 'Stop blocking',
			destructive: true,
			run: () => fleet.run(answering, 'Shadow mode on', (ctl) => ctl.shadow())
		});
	}
</script>

<Tiles {firewalls} />

<Card.Root>
	<Card.Header>
		<Card.Title>Firewalls</Card.Title>
		<Card.Description>Choose one to see its rules, knobs and interfaces. A change made here is made on every firewall that answers.</Card.Description>
		<Card.Action class="flex flex-wrap justify-end gap-2 {fleet.immutable ? 'hidden' : ''}">
			<Button size="sm" variant="outline" disabled={fleet.busy || answering.length === 0} onclick={shadow}>Shadow mode</Button>
			<Button size="sm" variant="outline" disabled={fleet.busy || answering.length === 0} onclick={() => (enforcing = true)}>Enforce…</Button>
			<Button size="sm" disabled={fleet.busy || answering.length === 0} onclick={() => (applying = true)}><PlusIcon />Apply a policy</Button>
		</Card.Action>
	</Card.Header>
	<Card.Content>
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>Firewall</Table.Head>
					<Table.Head>Mode</Table.Head>
					<Table.Head>On</Table.Head>
					<Table.Head>Policies</Table.Head>
					<Table.Head class="text-right">Seen</Table.Head>
					<Table.Head class="text-right">Blocked</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each firewalls as firewall (firewall.path)}
					{@const status = firewall.status}
					<Table.Row class="cursor-pointer" onclick={() => (fleet.chosen = firewall.name)}>
						<Table.Cell>
							<button type="button" class="flex items-center gap-2 text-left" onclick={() => (fleet.chosen = firewall.name)}>
								<span class="size-2 rounded-full {status?.running && !firewall.unreachable && !status.waiting?.length ? 'bg-good' : status || firewall.unreachable ? 'bg-destructive' : 'bg-muted-foreground'}"></span>
								<span class="font-mono font-medium">{firewall.name}</span>
								<span class="text-muted-foreground inline-block min-w-[6.5rem] text-xs tabular-nums">
									{firewall.unreachable ? 'unreachable' : status?.running ? `up ${duration(fleet.now - (status.started_at ?? fleet.now))}` : status ? 'down' : 'asking…'}
								</span>
							</button>
						</Table.Cell>
						{#if status}
							<Table.Cell>
								<span class="flex flex-wrap gap-1">
									{#if status.shadow}
										<Badge class="bg-shadow/15 text-foreground"><span class="bg-shadow size-2 rounded-full"></span>shadow</Badge>
									{:else}
										<Badge class="bg-good/15 text-foreground"><span class="bg-good size-2 rounded-full"></span>enforcing</Badge>
									{/if}
									{#if status.trial}<Badge class="bg-caution/20 text-foreground">on trial, {duration(status.trial.until - fleet.now)} left</Badge>{/if}
								</span>
							</Table.Cell>
							<Table.Cell>
								<span class="flex flex-wrap gap-1">
									{#each status.interfaces as iface (iface.index)}
										<Badge variant="secondary" class="font-mono">{iface.name}</Badge>
									{:else}
										{#if !status.waiting?.length}<Badge variant="destructive">none</Badge>{/if}
									{/each}
									{#each status.waiting ?? [] as iface (iface.name)}
										<Badge variant="destructive" title={iface.reason}>{iface.name}: not protected</Badge>
									{/each}
								</span>
							</Table.Cell>
							<Table.Cell class="font-mono text-xs">
								{#each status.policies as policy (policy.at)}
									<div>{splitName(policy.name).source}{#if policy.place !== 'default'}<span class="text-muted-foreground"> · {policy.at}</span>{/if}</div>
								{:else}
									<span class="text-muted-foreground font-sans">none: everything passes</span>
								{/each}
							</Table.Cell>
							<Table.Cell class="text-right tabular-nums">{count(status.counters.seen)}</Table.Cell>
							<Table.Cell class="text-right tabular-nums">{count(blocked(firewall))}</Table.Cell>
						{:else}
							<Table.Cell colspan={5} class="text-muted-foreground text-xs">{firewall.unreachable ?? ''}</Table.Cell>
						{/if}
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</Card.Content>
</Card.Root>

<Catalog {firewalls} />
<Offenders {firewalls} />

<Traffic {firewalls} />

<ApplyDialog bind:open={applying} targets={answering} />
<EnforceDialog bind:open={enforcing} targets={answering} />
