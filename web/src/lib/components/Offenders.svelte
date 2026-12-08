<script lang="ts">
	import { Badge } from '#lib/components/ui/badge/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { fleet } from '#lib/fleet.svelte.js';
	import type { Firewall } from '#lib/firewall.svelte.js';
	import { count, duration } from '#lib/format.js';
	import { geo } from '#lib/geo.svelte.js';

	// The sources the policies stopped, on one firewall or on several put
	// together, the most recent first.
	let { firewalls }: { firewalls: Firewall[] } = $props();

	$effect(() => {
		geo.load();
	});

	const several = $derived(firewalls.length > 1);
	// Whether any of them can say: one too old to know the command cannot.

	const add = (into: Record<string, number>, from: Record<string, number>) => {
		for (const [key, n] of Object.entries(from)) into[key] = (into[key] ?? 0) + n;
		return into;
	};
	const rows = $derived.by(() => {
		const bySource = new Map<string, { source: string; first: number; last: number; events: number; would: number; verdicts: Record<string, number>; rules: Record<string, number>; ports: Record<string, number>; at: string[] }>();
		for (const firewall of firewalls) {
			for (const offender of firewall.offenders ?? []) {
				const row = bySource.get(offender.source) ?? { source: offender.source, first: offender.first, last: offender.last, events: 0, would: 0, verdicts: {}, rules: {}, ports: {}, at: [] };
				row.first = Math.min(row.first, offender.first);
				row.last = Math.max(row.last, offender.last);
				row.events += offender.events;
				row.would += offender.would;
				add(row.verdicts, offender.verdicts);
				add(row.rules, offender.rules);
				add(row.ports, offender.ports);
				row.at.push(firewall.name);
				bySource.set(offender.source, row);
			}
		}
		return [...bySource.values()].sort((a, b) => b.last - a.last).slice(0, 200);
	});

	// Countries by how many sources are registered in each, the most first.
	const countries = $derived.by(() => {
		const byName = new Map<string, { flag?: string; n: number }>();
		for (const row of rows) {
			const place = geo.of(row.source);
			if (place) byName.set(place.name, { flag: place.flag, n: (byName.get(place.name)?.n ?? 0) + 1 });
		}
		return [...byName].sort((a, b) => b[1].n - a[1].n).slice(0, 8);
	});

	const VERDICTS: Record<string, string> = { rst: 'reset', drop: 'dropped', ban: 'banned' };
</script>

<!-- Nothing to list, nothing drawn: the card is there once a policy has logged a source. -->
{#if rows.length > 0}
<Card.Root class="min-w-0">
	<Card.Header>
		<Card.Title>Offenders</Card.Title>
		<Card.Description>
			The addresses a policy stopped, the most recent first, and the country each is registered in. Only packets a policy calls
			<code class="font-mono text-xs">log()</code> for are listed, and only since the firewall last started.
		</Card.Description>
	</Card.Header>
	<Card.Content>
			{#if countries.length}
				<p class="mb-3 flex flex-wrap items-center gap-1.5 text-xs">
					<span class="text-muted-foreground">{count(rows.length)} addresses, from</span>
					{#each countries as [name, { flag, n }] (name)}<Badge variant="secondary">{#if flag}<span aria-hidden="true">{flag}</span>{/if}{name} <span class="text-muted-foreground tabular-nums">{n}</span></Badge>{/each}
				</p>
			{/if}
			<div class="max-h-[28rem] overflow-auto">
				<Table.Root>
					<Table.Header>
						<Table.Row>
							<Table.Head>Address</Table.Head>
							<Table.Head>Registered in</Table.Head>
							<Table.Head class="text-right">Times</Table.Head>
							<Table.Head>For</Table.Head>
							<Table.Head>Port</Table.Head>
							{#if several}<Table.Head>At</Table.Head>{/if}
							<Table.Head class="text-right">Last</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each rows as row (row.source)}
							{@const place = geo.of(row.source)}
							<Table.Row>
								<Table.Cell class="font-mono text-xs font-medium">{row.source}</Table.Cell>
								<Table.Cell>
									{#if place}
										{#if place.flag}<span class="mr-1.5 text-base leading-none" aria-hidden="true">{place.flag}</span>{/if}{place.name}{#if place.code}<span class="text-muted-foreground ml-1.5 font-mono text-xs">{place.code}</span>{/if}
									{:else}
										<span class="text-muted-foreground">not known</span>
									{/if}
								</Table.Cell>
								<Table.Cell class="text-right tabular-nums">
									{count(row.events)}{#if row.would}<span class="text-muted-foreground text-xs"> · {count(row.would)} in shadow</span>{/if}
								</Table.Cell>
								<Table.Cell>
									<span class="flex flex-wrap gap-1">
										{#each Object.keys(row.rules) as rule (rule)}<Badge class="bg-rst/15 text-foreground font-mono">{rule}</Badge>{/each}
										{#each Object.keys(row.verdicts) as verdict (verdict)}<span class="text-muted-foreground text-xs">{VERDICTS[verdict] ?? verdict}</span>{/each}
									</span>
								</Table.Cell>
								<Table.Cell class="font-mono text-xs">{Object.keys(row.ports).join(', ')}</Table.Cell>
								{#if several}<Table.Cell class="font-mono text-xs">{row.at.join(', ')}</Table.Cell>{/if}
								<Table.Cell class="text-muted-foreground text-right text-xs whitespace-nowrap">{duration(Math.max(0, fleet.now - row.last))} ago</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
	</Card.Content>
</Card.Root>
{/if}
