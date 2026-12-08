<script lang="ts">
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import tap from '../../../../contrib/ops/policies/census/tap.pfc?raw';
	import { catalog } from '#lib/catalog.svelte.js';
	import { fleet } from '#lib/fleet.svelte.js';
	import type { Firewall } from '#lib/firewall.svelte.js';
	import { count, duration } from '#lib/format.js';

	/* What is arriving that nothing in place stops. The census runs copies
	 * of packets through every policy in git, off the packet path, on the
	 * machine: nothing of it is sent anywhere.
	 */
	let { firewalls }: { firewalls: Firewall[] } = $props();

	// While this is on the page, the firewalls are asked for the census as often as for the rest.
	$effect(() => {
		const watched = firewalls;
		for (const firewall of watched) firewall.watch(true);
		return () => watched.forEach((firewall) => firewall.watch(false));
	});

	const several = $derived(firewalls.length > 1);
	const able = $derived(firewalls.filter((firewall) => firewall.census !== null));
	const counting = $derived(able.filter((firewall) => firewall.census?.on));

	// A policy's count on every firewall together, the most first: only the ones hit.
	const counted = $derived.by(() => {
		const byName = new Map<string, { name: string; description: string | null; severity: string | null; cves: string[]; hits: number; sources: number; last: number; at: string[]; inPlace: string[] }>();
		for (const firewall of counting) {
			for (const policy of firewall.census?.policies ?? []) {
				if (policy.hits === 0) continue;
				const key = policy.name.replace(/@[^@/]*$/, '');
				const row = byName.get(key) ?? { name: key, description: policy.description, severity: policy.severity, cves: policy.cves, hits: 0, sources: 0, last: 0, at: [], inPlace: [] };
				row.hits += policy.hits;
				row.sources += policy.sources;
				row.last = Math.max(row.last, policy.last ?? 0);
				row.at.push(firewall.name);
				if (policy.in_place) row.inPlace.push(firewall.name);
				byName.set(key, row);
			}
		}
		return [...byName.values()].sort((a, b) => b.hits - a.hits);
	});
	const sampled = $derived(counting.reduce((sum, firewall) => sum + (firewall.census?.sampled ?? 0), 0));
	const skipped = $derived(counting.reduce((sum, firewall) => sum + (firewall.census?.skipped ?? 0), 0));

	let asking = $state(false);

	$effect(() => {
		catalog.load();
	});

	// The name the tap goes under on a firewall, and whether it is there.
	const TAP = 'census/tap.pfc';
	const tapped = (firewall: Firewall) => (firewall.status?.policies ?? []).some((policy) => policy.place === 'first' && policy.name.replace(/@[^@/]*$/, '').endsWith(TAP));
	const untapped = $derived(counting.filter((firewall) => !tapped(firewall)));

	async function doing(work: () => Promise<unknown>) {
		asking = true;
		try {
			await work();
		} catch {
			// Said already, by the toast.
		} finally {
			asking = false;
		}
	}

	/* On: the tap goes to run first, where it copies packets and stops
	 * none, and the census is given every policy in git to count with.
	 */
	const censusOn = () =>
		doing(async () => {
			const policies = await Promise.all(catalog.entries.map(async (entry) => ({ name: entry.name, source: await catalog.source(entry) })));
			await fleet.run(able, `The census is on, counting with ${policies.length} policies`, async (ctl) => {
				// A firewall that has the tap already, from the fleet's repository say, is given no second one.
				const firewall = able.find((each) => each.ctl === ctl);
				if (!firewall || !tapped(firewall)) await ctl.apply({ name: TAP, source: tap }, { at: 'first' });
				return ctl.censusOn(policies);
			});
		});

	const censusOff = () =>
		doing(() =>
			fleet.run(counting, 'The census is off', async (ctl) => {
				/* The tap goes with it when it is all that runs first. Beside
				 * other policies it stays: the chain is cleared as a whole, and
				 * theirs is not this panel's to clear.
				 */
				const first = (counting.find((firewall) => firewall.ctl === ctl)?.status?.policies ?? []).filter((policy) => policy.place === 'first');
				if (first.length > 0 && first.every((policy) => policy.name.endsWith(TAP))) await ctl.clear('first').catch(() => {});
				return ctl.censusOff();
			})
		);

	const SEVERITY: Record<string, string> = { critical: 'bg-drop/15', high: 'bg-rst/15' };
</script>

<Card.Root class="min-w-0">
	<Card.Header>
		<div class="flex flex-wrap items-start justify-between gap-3">
			<div class="grid gap-1.5">
				<Card.Title>Census</Card.Title>
				<Card.Description>
					What is arriving that no policy in place stops, counted by running copies of packets through every policy in git. It is
					counted on the machine, and nothing of it leaves there.
				</Card.Description>
			</div>
			{#if able.length && !fleet.immutable}
				<div class="flex flex-wrap items-center gap-2">
					{#if counting.length}
						<Button size="sm" variant="ghost" disabled={asking || fleet.busy} onclick={censusOff}>Turn the census off</Button>
					{:else}
						<Button size="sm" disabled={asking || fleet.busy || catalog.entries.length === 0} onclick={censusOn}>Turn the census on</Button>
					{/if}
				</div>
			{/if}
		</div>
	</Card.Header>
	<Card.Content class="grid gap-6">
		{#if able.length === 0}
			<p class="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">{several ? 'These firewalls are' : 'This firewall is'} too old for it: it needs a pfw that knows the <code class="font-mono text-xs">census</code> command.</p>
		{:else if counting.length === 0}
			<p class="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">
				{#if fleet.immutable}
					The census is off. It is turned on in the fleet's repository: <code class="font-mono text-xs">pfw_census: true</code> in a group's file, or Watching in pfw menuconfig.
				{:else if catalog.entries.length}
					The census is off. Turning it on puts a tap policy to run first, which copies packets and stops none, and counts with the {catalog.entries.length} policies in git.
				{:else}
					The census is off, and there are no policies in git here to count with: a deploy writes them beside the page.
				{/if}
			</p>
		{:else}
			<section class="grid gap-2">
				<p class="text-muted-foreground text-xs">
					{count(sampled)} packets run through {counting[0].census?.policies.length ?? 0} policies{several ? ` on ${counting.map((firewall) => firewall.name).join(', ')}` : ''}{skipped
						? `; ${count(skipped)} more were over the budget and skipped`
						: ''}.
				</p>
				{#if untapped.length}
					<p class="border-caution/40 bg-caution/10 rounded-lg border p-3 text-sm">
						No tap policy is running first on {untapped.map((firewall) => firewall.name).join(' and ')}, so nothing is copied there to count. A deploy puts it there when the group's file in the fleet's repository says pfw_census: true (pfw menuconfig, Watching).
					</p>
				{/if}
				{#if counted.length === 0}
					<p class="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">No policy would have stopped any of them.</p>
				{:else}
					<Table.Root>
						<Table.Header>
							<Table.Row>
								<Table.Head>Policy</Table.Head>
								<Table.Head>For</Table.Head>
								<Table.Head class="text-right">Would have stopped</Table.Head>
								<Table.Head class="text-right">Addresses</Table.Head>
								<Table.Head>In place</Table.Head>
								<Table.Head class="text-right">Last</Table.Head>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each counted as row (row.name)}
								<Table.Row>
									<Table.Cell class="align-top font-mono text-xs font-medium">{row.name}</Table.Cell>
									<Table.Cell class="max-w-sm align-top text-sm whitespace-normal">
										{row.description ?? ''}
										{#if row.severity}<Badge class="text-foreground ml-1 {SEVERITY[row.severity] ?? 'bg-muted'}">{row.severity}</Badge>{/if}
										{#each row.cves as cve (cve)}<Badge variant="outline" class="ml-1 font-mono">{cve}</Badge>{/each}
									</Table.Cell>
									<Table.Cell class="text-right align-top tabular-nums">{count(row.hits)}</Table.Cell>
									<Table.Cell class="text-right align-top tabular-nums">{count(row.sources)}</Table.Cell>
									<Table.Cell class="align-top">
										{#if row.inPlace.length === row.at.length}
											<Badge class="bg-pass/15 text-foreground">yes</Badge>
										{:else if row.inPlace.length}
											<span class="text-xs">on {row.inPlace.join(', ')}</span>
										{:else}
											<Badge class="bg-rst/15 text-foreground">no</Badge>
										{/if}
									</Table.Cell>
									<Table.Cell class="text-muted-foreground text-right align-top text-xs whitespace-nowrap">{row.last ? `${duration(Date.now() - row.last)} ago` : ''}</Table.Cell>
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>
				{/if}
			</section>
		{/if}
	</Card.Content>
</Card.Root>
