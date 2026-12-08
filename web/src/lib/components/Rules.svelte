<script lang="ts">
	import { Badge } from '#lib/components/ui/badge/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import type { Firewall } from '#lib/firewall.svelte.js';
	import { count, nanos } from '#lib/format.js';

	let { firewall }: { firewall: Firewall } = $props();

	const programs = $derived(firewall.status?.programs ?? []);
	const speeds = $derived(firewall.metrics?.ruleSpeeds ?? {});

	// Every named rule of every policy in place, the busiest first.
	const rules = $derived(
		programs
			.flatMap(({ at, rules, enforced_rules, timing }) =>
				Object.entries(rules)
					.filter(([rule]) => rule !== '-')
					.map(([rule, hits]) => {
						const { runs = 0, ns = 0 } = timing?.[rule] ?? {};
						return { id: `${at}\n${rule}`, at, rule, hits, stopped: enforced_rules?.[rule] ?? 0, each: runs > 0 ? ns / runs : null };
					})
			)
			.sort((a, b) => b.hits - a.hits)
	);
	const most = $derived(Math.max(1, ...rules.map((rule) => rule.hits)));

	// The packets that ended on no rule, in every program.
	const unmatched = $derived.by(() => {
		const slots = programs.map(({ timing }) => timing?.['-']);
		const runs = slots.reduce((sum, t) => sum + (t?.runs ?? 0), 0);
		return runs > 0 ? slots.reduce((sum, t) => sum + (t?.ns ?? 0), 0) / runs : null;
	});
</script>

<Card.Root>
	<Card.Header>
		<Card.Title>Rules</Card.Title>
		<Card.Description>
			The times each named rule decided a packet, since its policy was applied.
			{#if unmatched !== null}Packets that matched no rule took {nanos(unmatched)} each to pass.{/if}
		</Card.Description>
	</Card.Header>
	<Card.Content>
		{#if rules.length === 0}
			<p class="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">No policy in place names a rule.</p>
		{:else}
			<Table.Root>
				<Table.Header>
					<Table.Row>
						<Table.Head>Rule</Table.Head>
						<Table.Head>In</Table.Head>
						<Table.Head class="text-right">Decided</Table.Head>
						<Table.Head class="w-1/4"></Table.Head>
						<Table.Head class="text-right">A second</Table.Head>
						<Table.Head class="text-right">Stopped after</Table.Head>
						<Table.Head class="text-right">Time each</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each rules as rule (rule.id)}
						<Table.Row>
							<Table.Cell><Badge class="bg-rst/15 text-foreground font-mono">{rule.rule}</Badge></Table.Cell>
							<Table.Cell class="text-muted-foreground font-mono text-xs">{rule.at}</Table.Cell>
							<Table.Cell class="text-right tabular-nums">{count(rule.hits)}</Table.Cell>
							<Table.Cell>
								<div class="bg-muted h-2 rounded-full"><div class="bg-rst h-2 rounded-full" style:width="{(100 * rule.hits) / most}%"></div></div>
							</Table.Cell>
							<Table.Cell class="text-muted-foreground text-right tabular-nums">{speeds[rule.id] > 0 ? `${count(speeds[rule.id])}/s` : ''}</Table.Cell>
							<Table.Cell class="text-right tabular-nums">{count(rule.stopped)}</Table.Cell>
							<Table.Cell class="text-muted-foreground text-right tabular-nums">{rule.each === null ? '' : nanos(rule.each)}</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		{/if}
	</Card.Content>
</Card.Root>
