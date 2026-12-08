<script lang="ts">
	import * as Card from '#lib/components/ui/card/index.js';
	import Sparkline from '#lib/components/Sparkline.svelte';
	import { summed, type Ink } from '#lib/chart.js';
	import type { Firewall } from '#lib/firewall.svelte.js';
	import { bytes, count, percent } from '#lib/format.js';

	// One firewall's counters, or several firewalls' added together.
	let { firewalls }: { firewalls: Firewall[] } = $props();

	const answered = $derived(firewalls.filter((firewall) => firewall.status));
	const at = $derived(Math.max(0, ...answered.map((firewall) => firewall.at)));
	const sum = (read: (firewall: Firewall) => number | undefined) => answered.reduce((total, firewall) => total + Number(read(firewall) ?? 0), 0);

	// A speed across them: now, and second by second over the last minute.
	const speed = (name: string) => summed(answered, name);

	const tiles = $derived.by(() => {
		if (answered.length === 0) return [];
		const seen = sum((f) => f.status?.counters.seen);
		const passed = sum((f) => f.status?.counters.passed);
		const dropped = sum((f) => f.status?.counters.dropped);
		const rsts = sum((f) => f.status?.counters.rsts);
		const bans = sum((f) => f.status?.counters.bans);
		const shadowing = answered.some((firewall) => firewall.status?.shadow);
		return [
			{ label: 'packets seen', value: count(seen), note: answered.length > 1 ? `reached the ${answered.length} firewalls` : 'reached the firewall', speed: 'packets', color: 'pass' },
			{ label: 'passed', value: count(passed), note: `${percent(passed, seen)} of what was seen`, speed: 'passed', color: 'good' },
			{ label: 'blocked', value: count(dropped + rsts), note: `drop ${count(dropped)} · rst ${count(rsts)} · ban ${count(bans)}`, speed: 'blocked', color: 'drop' },
			shadowing
				? { label: 'would block', value: count(sum((f) => f.status?.shadowed)), note: 'let through by shadow mode', speed: 'would block', color: 'shadow' }
				: { label: 'payload read', value: bytes(sum((f) => Number(f.metrics?.stats.scanned_bytes ?? 0))), note: 'searched by the policies', speed: 'scanned', color: 'scan' }
		].map((tile) => ({ ...tile, color: tile.color as keyof Ink, moving: speed(tile.speed) }));
	});

	const rate = (name: string, now: number) => `${name === 'scanned' ? bytes(Math.round(now)) : count(Math.round(now))}/s`;
</script>

<div class="grid grid-cols-2 gap-4 lg:grid-cols-4">
	{#each tiles as tile (tile.label)}
		<Card.Root class="gap-0 overflow-hidden py-0">
			<div class="px-4 pt-4">
				<p class="text-muted-foreground flex items-center gap-1.5 text-xs font-medium">
					<span class="size-2 rounded-full" style:background="var(--{tile.color})"></span>{tile.label}
				</p>
				<p class="mt-1 flex items-baseline gap-2">
					<span class="text-3xl font-semibold tracking-tight tabular-nums">{tile.value}</span>
					{#if tile.moving.known}<span class="text-muted-foreground text-xs tabular-nums">{rate(tile.speed, tile.moving.now)}</span>{/if}
				</p>
				<p class="text-muted-foreground mt-0.5 truncate text-xs">{tile.note}</p>
			</div>
			<div class="mt-2"><Sparkline values={tile.moving.history} {at} color={tile.color} label="{tile.label} a second, over the last minute" format={(value) => rate(tile.speed, value)} /></div>
		</Card.Root>
	{/each}
</div>
