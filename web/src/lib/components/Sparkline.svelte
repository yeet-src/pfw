<script lang="ts">
	import { mode } from 'mode-watcher';
	import Chart from '#lib/components/Chart.svelte';
	import { base, before, ceiling, inks, sliding, type Ink, type Option } from '#lib/chart.js';

	// The last minute of a speed, drawn small: a line, the area under it, and
	// the value under the pointer.
	let { values, at, color, label, format }: { values: (number | null)[]; at: number; color: keyof Ink; label: string; format: (value: number) => string } = $props();

	const option = $derived.by((): Option => {
		const ink = inks(mode.current);
		return {
			...base(ink),
			animation: false,
			legend: { show: false },
			grid: { left: 0, right: 0, top: 4, bottom: 0 },
			tooltip: { ...(base(ink).tooltip as object), trigger: 'axis', axisPointer: { type: 'line', snap: true, label: { show: false }, lineStyle: { color: ink.muted } }, formatter: (items: { value: [number, number | null] }[]) => `${format(items[0].value[1] ?? 0)} <span style="opacity:.6">${before(items[0].value[0])}s ago</span>`, confine: true },
			xAxis: { type: 'value', show: false },
			yAxis: { type: 'value', show: false, min: 0, max: ceiling(values).max },
			series: [{ id: 'speed', type: 'line', data: sliding(values, at), smooth: 0.25, showSymbol: false, symbolSize: 7, lineStyle: { width: 2, color: ink[color] }, itemStyle: { color: ink[color], borderColor: ink.card, borderWidth: 2 }, areaStyle: { color: ink[color], opacity: 0.14 } }]
		};
	});
</script>

<Chart {option} {label} class="h-9" streaming ticks={false} />
