<script lang="ts">
	import { mode } from 'mode-watcher';
	import * as Card from '#lib/components/ui/card/index.js';
	import Chart from '#lib/components/Chart.svelte';
	import { axis, base, before, firewallInk, inks, mixed, NAMED, scale, sliding, summed, type Option, ceiling } from '#lib/chart.js';
	import type { Firewall } from '#lib/firewall.svelte.js';
	import { bytes, count, nanos, percent, splitName } from '#lib/format.js';

	// What the packets did, drawn: one firewall's, or several firewalls' added
	// together and, where it says more, side by side.
	let { firewalls }: { firewalls: Firewall[] } = $props();

	const ink = $derived(inks(mode.current));
	const answered = $derived(firewalls.filter((firewall) => firewall.metrics));
	const several = $derived(firewalls.length > 1);
	const total = (read: (firewall: Firewall) => number | undefined) => answered.reduce((sum, firewall) => sum + Number(read(firewall) ?? 0), 0);
	const rate = (value: unknown) => `${count(Math.round(Number(value)))}/s`;
	// The second the newest sample is of, on whichever firewall is furthest on.
	const at = $derived(Math.max(0, ...answered.map((firewall) => firewall.at)));
	const ago = (value: number) => (value === 0 ? 'now' : `${-value}s ago`);

	// A line over the last minute, with the area under it faint.
	const line = (id: string, color: string, data: (number | null)[], more: object = {}) => ({
		id,
		name: id,
		type: 'line',
		data: sliding(data, at),
		smooth: 0.25,
		showSymbol: false,
		symbolSize: 8,
		lineStyle: { width: 2, color },
		itemStyle: { color, borderColor: ink.card, borderWidth: 2 },
		areaStyle: { color, opacity: 0.1 },
		emphasis: { focus: 'series', lineStyle: { width: 2.5 } },
		blur: { lineStyle: { opacity: 0.25 }, areaStyle: { opacity: 0.03 } },
		...more
	});
	// The last minute, streaming: the points stand at their seconds and the
	// window scrolls over them (Chart.svelte), so nothing here animates. Under
	// the pointer, every series at that second.
	type Pointed = { marker: string; seriesName: string; value: [number, number | null] };
	const overTime = (format: (value: unknown) => string, values: (number | null)[], gutter = 56) => ({
		animation: false,
		// The plot's edges are fixed: sized to the labels, it would shift as they change.
		grid: { left: gutter, right: 14, top: 34, bottom: 6, outerBoundsMode: 'none' },
		tooltip: {
			...(base(ink).tooltip as object),
			trigger: 'axis',
			axisPointer: { type: 'line', snap: true, label: { show: false }, lineStyle: { color: ink.muted, type: 'solid' } },
			formatter: (items: Pointed[]) =>
				`<span style="opacity:.65">${ago(-before(items[0].value[0]))}</span>` +
				items.map((item) => `<div style="display:flex;gap:16px;justify-content:space-between">${item.marker}${item.seriesName}<b style="margin-left:auto">${format(item.value[1] ?? 0)}</b></div>`).join('')
		},
		xAxis: { type: 'value', ...axis(ink), splitLine: { show: false }, axisLabel: { show: false } },
		yAxis: { type: 'value', ...axis(ink), axisLine: { show: false }, axisLabel: { ...axis(ink).axisLabel, formatter: format }, ...ceiling(values) }
	});

	// Passed, blocked and would-block, a second.
	const verdicts = $derived.by((): Option => {
		const passed = summed(answered, 'passed');
		const blocked = summed(answered, 'blocked');
		const would = summed(answered, 'would block');
		return {
			...base(ink),
			...overTime(rate, [...passed.history, ...blocked.history, ...would.history]),
			series: [line('passed', ink.good, passed.history), line('blocked', ink.drop, blocked.history), line('would block', ink.shadow, would.history)]
		};
	});

	// The same packets by the firewall they reached, one on another.
	const shown = $derived(answered.map((firewall) => ({ firewall, index: firewalls.indexOf(firewall) })));
	const byFirewall = $derived.by((): Option => {
		const named = shown.filter(({ index }) => index < NAMED);
		const others = shown.filter(({ index }) => index >= NAMED).map(({ firewall }) => firewall);
		const length = summed(answered, 'packets').history.length;
		// Second by second from what the page has kept of each, so every band
		// stands on the same seconds as the one under it.
		const upTo = (some: Firewall[]) => {
			const bySecond = some.map((firewall) => new Map(firewall.kept));
			return Array.from({ length }, (_, i) => {
				const second = at - (length - 1 - i) * 1000;
				const known = bySecond.map((kept) => kept.get(second)).filter((value) => value !== undefined);
				return known.length ? known.reduce((sum, value) => sum + value, 0) : null;
			});
		};
		// Stood one on another here, second by second: each band is drawn up
		// to the sum so far, the tallest at the back, and says its own share.
		const bands = [
			...named.map(({ firewall, index }) => ({ name: firewall.name, color: firewallInk(ink, index), own: upTo([firewall]) })),
			...(others.length ? [{ name: `${others.length} others`, color: ink.other, own: upTo(others) }] : [])
		];
		const so: number[] = Array.from({ length }, () => 0);
		const series = bands.map(({ name, color, own }, order) => {
			const top = own.map((value, i) => (value === null ? null : (so[i] += value)));
			return {
				...line(name, color, top, { z: bands.length - order, areaStyle: { color: mixed(color, ink.card, 0.4), opacity: 1 } }),
				data: sliding(top, at).map((point, i) => ({ ...point, value: [...point.value, own[i]] }))
			};
		});
		const time = overTime(rate, so);
		return {
			...base(ink),
			...time,
			tooltip: {
				...time.tooltip,
				formatter: (items: { marker: string; seriesName: string; value: [number, number | null, number | null] }[]) =>
					`<span style="opacity:.65">${ago(-before(items[0].value[0]))}</span>` +
					items.map((item) => `<div style="display:flex;gap:16px">${item.marker}${item.seriesName}<b style="margin-left:auto">${rate(item.value[2] ?? 0)}</b></div>`).join('') +
					`<div style="display:flex;gap:16px;opacity:.65">all<b style="margin-left:auto">${rate(Math.max(0, ...items.map((item) => item.value[1] ?? 0)))}</b></div>`
			},
			series
		};
	});

	// What stopped a packet, or would have: the parts of everything stopped.
	const stopped = $derived([
		{ name: 'dropped', value: total((f) => f.status?.counters.dropped), color: ink.drop },
		{ name: 'reset', value: total((f) => f.status?.counters.rsts), color: ink.rst },
		{ name: 'would block', value: total((f) => f.status?.shadowed), color: ink.shadow }
	]);
	const stoppedTotal = $derived(stopped.reduce((sum, part) => sum + part.value, 0));
	const stops = $derived.by((): Option => ({
		...base(ink),
		tooltip: { ...(base(ink).tooltip as object), trigger: 'item', valueFormatter: (value: unknown) => `${count(Number(value))} · ${percent(Number(value), stoppedTotal)}` },
		legend: { ...(base(ink).legend as object), top: 'auto', bottom: 0, left: 'center' },
		series: [
			{
				id: 'stopped',
				type: 'pie',
				radius: ['52%', '78%'],
				center: ['50%', '44%'],
				padAngle: 2,
				minAngle: 4,
				itemStyle: { borderRadius: 4, borderColor: ink.card, borderWidth: 2 },
				label: { show: true, position: 'center', formatter: () => `{n|${count(stoppedTotal)}}\n{t|stopped}`, rich: { n: { fontSize: 22, fontWeight: 600, color: ink.text, lineHeight: 28 }, t: { fontSize: 11, color: ink.muted } } },
				emphasis: { scale: true, scaleSize: 6, focus: 'self' },
				blur: { itemStyle: { opacity: 0.3 } },
				data: stopped.filter((part) => part.value > 0).map(({ name, value, color }) => ({ name, value, itemStyle: { color } }))
			}
		]
	}));

	// How long deciding one packet took, as the firewall sorted them.
	const decide = $derived.by(() => {
		const histograms = answered.map((firewall) => firewall.metrics?.stats.decide_hist).filter((histogram) => histogram !== undefined);
		const bounds = histograms[0]?.bounds ?? [];
		const counts = Array.from({ length: bounds.length + 1 }, (_, i) => histograms.reduce((sum, histogram) => sum + (histogram.counts[i] ?? 0), 0));
		const all = counts.reduce((sum, n) => sum + n, 0);
		// The time half of them, and all but one in a hundred, were under.
		const under = (share: number) => {
			let seen = 0;
			for (let i = 0; i < counts.length; i++) {
				seen += counts[i];
				if (seen >= all * share) return i < bounds.length ? nanos(bounds[i]) : `over ${nanos(bounds.at(-1) ?? 0)}`;
			}
			return null;
		};
		const labels = counts.map((_, i) => (i === 0 ? `under ${nanos(bounds[0])}` : i === bounds.length ? `over ${nanos(bounds[i - 1])}` : `${nanos(bounds[i - 1])} to ${nanos(bounds[i])}`));
		const ticks = counts.map((_, i) => (i < bounds.length ? nanos(bounds[i]) : ''));
		const option: Option = {
			...base(ink),
			legend: { show: false },
			grid: { left: 4, right: 12, top: 12, bottom: 4, outerBoundsMode: 'same', outerBoundsContain: 'axisLabel' },
			tooltip: {
				...(base(ink).tooltip as object),
				trigger: 'axis',
				axisPointer: { type: 'shadow', shadowStyle: { color: ink.muted, opacity: 0.08 } },
				formatter: (items: { dataIndex: number; value: number }[]) => `${labels[items[0].dataIndex]}<br><b>${count(items[0].value)}</b> packets · ${percent(items[0].value, all)}`
			},
			xAxis: { type: 'category', data: ticks, ...axis(ink), splitLine: { show: false }, axisLabel: { ...axis(ink).axisLabel, interval: 2 } },
			yAxis: { type: 'value', ...axis(ink), axisLine: { show: false }, axisLabel: { ...axis(ink).axisLabel, formatter: (value: number) => count(value) }, splitNumber: 3 },
			series: [{ id: 'decide', type: 'bar', data: counts, barCategoryGap: '12%', itemStyle: { color: ink.pass, borderRadius: [4, 4, 0, 0] }, emphasis: { itemStyle: { color: ink.pass, opacity: 1, shadowBlur: 8, shadowColor: ink.pass } } }]
		};
		return { option, all, half: under(0.5), most: under(0.99) };
	});

	// Each named rule: the packets it decided, by firewall, and what one run costs.
	const rules = $derived.by(() => {
		const hits = new Map<string, { each: number[]; runs: number; ns: number }>();
		shown.forEach(({ firewall }, column) => {
			for (const program of firewall.metrics?.stats.programs ?? []) {
				for (const [rule, n] of Object.entries(program.rules)) {
					if (rule === '-') continue;
					const row = hits.get(rule) ?? { each: shown.map(() => 0), runs: 0, ns: 0 };
					row.each[column] += Number(n);
					row.runs += program.timing?.[rule]?.runs ?? 0;
					row.ns += program.timing?.[rule]?.ns ?? 0;
					hits.set(rule, row);
				}
			}
		});
		// The busiest twelve, the busiest at the top of an axis that counts upward.
		const rows = [...hits.entries()].map(([rule, row]) => ({ rule, ...row, all: row.each.reduce((sum, n) => sum + n, 0) })).sort((a, b) => b.all - a.all).slice(0, 12).reverse();
		const names = rows.map((row) => row.rule);
		const frame = (format: (value: number) => string): Option => ({
			...base(ink),
			grid: { left: 4, right: 16, top: several ? 30 : 8, bottom: 4, outerBoundsMode: 'same', outerBoundsContain: 'axisLabel' },
			xAxis: { type: 'value', ...axis(ink), axisLine: { show: false }, axisLabel: { ...axis(ink).axisLabel, formatter: format }, splitNumber: 3 },
			yAxis: { type: 'category', data: names, ...axis(ink), splitLine: { show: false }, axisLabel: { ...axis(ink).axisLabel, fontFamily: 'ui-monospace, Menlo, monospace', color: ink.text } },
			tooltip: { ...(base(ink).tooltip as object), trigger: 'axis', axisPointer: { type: 'shadow', shadowStyle: { color: ink.muted, opacity: 0.08 } }, valueFormatter: (value: unknown) => format(Number(value)) }
		});
		const bar = { type: 'bar', barMaxWidth: 18, emphasis: { focus: 'series' }, blur: { itemStyle: { opacity: 0.3 } } };
		const decided: Option = {
			...frame(count),
			legend: { ...(base(ink).legend as object), show: several },
			series: shown.map(({ firewall, index }, column) => ({
				...bar,
				id: firewall.name,
				name: firewall.name,
				stack: 'rule',
				data: rows.map((row) => row.each[column]),
				itemStyle: { color: firewallInk(ink, index), borderColor: ink.card, borderWidth: several ? 1 : 0, borderRadius: column === shown.length - 1 ? [0, 4, 4, 0] : 0 }
			}))
		};
		const cost: Option = {
			...frame(nanos),
			legend: { show: false },
			series: [{ ...bar, id: 'cost', name: 'one run', data: rows.map((row) => (row.runs > 0 ? Math.round(row.ns / row.runs) : 0)), itemStyle: { color: ink.caution, borderRadius: [0, 4, 4, 0] } }]
		};
		return { decided, cost, any: rows.length > 0, height: `${Math.max(120, rows.length * 30 + (several ? 60 : 36))}px` };
	});

	// Payload searched, and flows begun, a second.
	const scanned = $derived.by((): Option => {
		const speed = summed(answered, 'scanned');
		const format = (value: unknown) => `${bytes(Math.round(Number(value)))}/s`;
		return { ...base(ink), legend: { show: false }, ...overTime(format, speed.history, 72), grid: { left: 72, right: 14, top: 12, bottom: 6, outerBoundsMode: 'none' }, series: [line('payload read', ink.scan, speed.history, { areaStyle: { color: ink.scan, opacity: 0.22 } })] };
	});
	const flows = $derived.by((): Option => {
		const speed = summed(answered, 'flows');
		return {
			...base(ink),
			legend: { show: false },
			...overTime(rate, speed.history),
			grid: { left: 56, right: 14, top: 12, bottom: 6, outerBoundsMode: 'none' },
			series: [{ id: 'flows', name: 'new flows', type: 'bar', data: sliding(speed.history.map((value) => (value === null ? null : Math.round(value))), at), barWidth: 3, itemStyle: { color: ink.shadow, borderRadius: [2, 2, 0, 0] }, emphasis: { itemStyle: { color: ink.shadow, shadowBlur: 8, shadowColor: ink.shadow } } }]
		};
	});

	const heatTip = (text: (cell: number[]) => string) => ({ ...(base(ink).tooltip as object), trigger: 'item', formatter: (item: { value: number[] }) => text(item.value) });
	const heat = $derived({ type: 'heatmap', itemStyle: { borderColor: ink.card, borderWidth: 1, borderRadius: 2 }, emphasis: { itemStyle: { borderColor: ink.text, borderWidth: 1 } }, progressive: 0 });

	// Deciding time against the clock: a column an answer, a row a length of
	// time, and the darker a cell the more packets took that long just then.
	const decideHeat = $derived.by(() => {
		const bounds = answered.map((firewall) => firewall.metrics?.stats.decide_hist?.bounds).find((b) => b) ?? [];
		const cells = new Map<string, number>();
		for (const firewall of answered) {
			firewall.decided.forEach(({ counts }, i) => {
				const column = 60 - (firewall.decided.length - i);
				counts.forEach((n, row) => n > 0 && cells.set(`${column},${row}`, (cells.get(`${column},${row}`) ?? 0) + n));
			});
		}
		const data = [...cells].map(([key, n]) => [...key.split(',').map(Number), n]);
		const rows = Array.from({ length: bounds.length + 1 }, (_, i) => (i < bounds.length ? nanos(bounds[i]) : 'more'));
		const span = (row: number) => (row === 0 ? `under ${nanos(bounds[0])}` : row === bounds.length ? `over ${nanos(bounds[row - 1])}` : `${nanos(bounds[row - 1])} to ${nanos(bounds[row])}`);
		const option: Option = {
			...base(ink),
			legend: { show: false },
			grid: { left: 4, right: 14, top: 8, bottom: 4, outerBoundsMode: 'same', outerBoundsContain: 'axisLabel' },
			tooltip: heatTip(([column, row, n]) => `${span(row)}<br><b>${count(n)}</b> packets, ${ago(-(59 - column))}`),
			xAxis: { type: 'category', data: Array.from({ length: 60 }, (_, i) => i), ...axis(ink), splitLine: { show: false }, axisLabel: { ...axis(ink).axisLabel, interval: (index: number) => (59 - index) % 15 === 0, formatter: (value: string) => (Number(value) === 59 ? 'now' : `-${59 - Number(value)}s`) } },
			yAxis: { type: 'category', data: rows, ...axis(ink), splitLine: { show: false }, axisLabel: { ...axis(ink).axisLabel, interval: 2 } },
			visualMap: scale(ink, ink.pass, Math.max(0, ...data.map((cell) => cell[2]))),
			series: [{ ...heat, id: 'decide-heat', data }]
		};
		return { option, any: data.length > 0 };
	});

	// Packets a second as a field of seconds. Several firewalls: a row each,
	// over the last minute. One: a row a minute, for as long as the page has
	// watched, up to ten.
	const field = $derived.by(() => {
		const cells: number[][] = [];
		let rows: string[];
		if (several) {
			rows = answered.map((firewall) => firewall.name);
			answered.forEach((firewall, row) => {
				for (const [second, value] of firewall.kept) {
					const behind = Math.round((at - second) / 1000);
					if (behind >= 0 && behind < 60) cells.push([59 - behind, row, Math.round(value)]);
				}
			});
		} else {
			const kept = answered[0]?.kept ?? [];
			const minutes = Math.max(1, Math.ceil(Math.round((at - (kept[0]?.[0] ?? at)) / 1000 + 1) / 60));
			rows = Array.from({ length: minutes }, (_, i) => (i === 0 ? 'this minute' : `${i}m before`));
			for (const [second, value] of kept) {
				const behind = Math.round((at - second) / 1000);
				if (behind >= 0) cells.push([59 - (behind % 60), Math.floor(behind / 60), Math.round(value)]);
			}
		}
		const option: Option = {
			...base(ink),
			legend: { show: false },
			grid: { left: 4, right: 14, top: 8, bottom: 4, outerBoundsMode: 'same', outerBoundsContain: 'axisLabel' },
			tooltip: heatTip(([column, row, n]) => `${rows[row]}, ${ago(-(59 - column))}<br><b>${rate(n)}</b>`),
			xAxis: { type: 'category', data: Array.from({ length: 60 }, (_, i) => i), ...axis(ink), splitLine: { show: false }, axisLabel: { ...axis(ink).axisLabel, interval: (index: number) => (59 - index) % 15 === 0, formatter: (value: string) => (Number(value) === 59 ? 'now' : `-${59 - Number(value)}s`) } },
			yAxis: { type: 'category', data: rows, inverse: true, ...axis(ink), splitLine: { show: false }, axisLabel: { ...axis(ink).axisLabel, color: ink.text } },
			visualMap: scale(ink, ink.good, Math.max(0, ...cells.map((cell) => cell[2]))),
			series: [{ ...heat, id: 'field', data: cells }]
		};
		return { option, height: `${Math.max(96, rows.length * 26 + 40)}px` };
	});

	// The firewalls against each other, on what each does in a second: every
	// spoke is its own measure, and its end is the most any of them does.
	const SPOKES = [
		{ name: 'packets', speed: 'packets', format: rate },
		{ name: 'new flows', speed: 'flows', format: rate },
		{ name: 'payload read', speed: 'scanned', format: (value: unknown) => `${bytes(Math.round(Number(value)))}/s` },
		{ name: 'blocked', speed: 'blocked', format: rate },
		{ name: 'would block', speed: 'would block', format: rate }
	];
	const compared = $derived.by((): Option => {
		const mean = (firewall: Firewall, speed: string) => firewall.metrics?.speeds?.[speed]?.mean ?? 0;
		return {
			...base(ink),
			tooltip: {
				...(base(ink).tooltip as object),
				trigger: 'item',
				formatter: (item: { name: string; marker: string; value: number[] }) => `${item.marker}<b>${item.name}</b>, a second over the last minute` + SPOKES.map((spoke, i) => `<div style="display:flex;gap:16px"><span>${spoke.name}</span><b style="margin-left:auto">${spoke.format(item.value[i])}</b></div>`).join('')
			},
			radar: {
				center: ['50%', '56%'],
				radius: '64%',
				indicator: SPOKES.map((spoke) => ({ name: spoke.name, max: Math.max(1, ...answered.map((firewall) => mean(firewall, spoke.speed))) * 1.1 })),
				axisName: { color: ink.muted, fontSize: 11 },
				splitLine: { lineStyle: { color: ink.line } },
				splitArea: { show: false },
				axisLine: { lineStyle: { color: ink.line } }
			},
			series: [
				{
					id: 'compared',
					type: 'radar',
					symbolSize: 6,
					emphasis: { focus: 'self', lineStyle: { width: 3 } },
					blur: { lineStyle: { opacity: 0.2 }, areaStyle: { opacity: 0.03 }, itemStyle: { opacity: 0.2 } },
					data: shown.slice(0, NAMED).map(({ firewall, index }) => {
						const color = firewallInk(ink, index);
						return { name: firewall.name, value: SPOKES.map((spoke) => mean(firewall, spoke.speed)), lineStyle: { color, width: 2 }, itemStyle: { color }, areaStyle: { color, opacity: 0.14 } };
					})
				}
			]
		};
	});

	// Where the packets a rule decided went: from the firewall, through the
	// policy, to the rule. A band is as wide as its packets.
	const paths = $derived.by(() => {
		const links = new Map<string, { source: string; target: string; value: number }>();
		const nodes = new Map<string, string>();
		const add = (source: string, target: string, value: number) => {
			const link = links.get(`${source}\n${target}`) ?? { source, target, value: 0 };
			link.value += value;
			links.set(`${source}\n${target}`, link);
		};
		shown.forEach(({ firewall, index }) => {
			for (const program of firewall.metrics?.stats.programs ?? []) {
				const policy = splitName(program.policy).source;
				for (const [rule, n] of Object.entries(program.rules)) {
					if (rule === '-' || Number(n) <= 0) continue;
					nodes.set(firewall.name, firewallInk(ink, index)).set(policy, ink.other).set(`rule ${rule}`, ink.rst);
					add(firewall.name, policy, Number(n));
					add(policy, `rule ${rule}`, Number(n));
				}
			}
		});
		const option: Option = {
			...base(ink),
			legend: { show: false },
			tooltip: { ...(base(ink).tooltip as object), trigger: 'item', valueFormatter: (value: unknown) => `${count(Number(value))} packets` },
			series: [
				{
					id: 'paths',
					type: 'sankey',
					left: 4,
					right: 110,
					top: 8,
					bottom: 8,
					nodeWidth: 10,
					nodeGap: 14,
					draggable: false,
					data: [...nodes].map(([name, color]) => ({ name, itemStyle: { color, borderRadius: 3 } })),
					links: [...links.values()],
					label: { color: ink.text, fontSize: 11, fontFamily: 'ui-monospace, Menlo, monospace', formatter: (node: { name: string }) => node.name.split('/').at(-1) },
					lineStyle: { color: 'gradient', opacity: 0.35, curveness: 0.5 },
					emphasis: { focus: 'adjacency', lineStyle: { opacity: 0.6 } },
					blur: { lineStyle: { opacity: 0.08 }, itemStyle: { opacity: 0.3 }, label: { opacity: 0.4 } }
				}
			]
		};
		return { option, any: links.size >= 2 };
	});
</script>

{#if answered.length}
	<div class="grid gap-5 lg:grid-cols-3">
		<Card.Root class="min-w-0 lg:col-span-2">
			<Card.Header>
				<Card.Title>Packets a second</Card.Title>
				<Card.Description>The last minute, by what became of them{several ? `, on the ${answered.length} firewalls together` : ''}.</Card.Description>
			</Card.Header>
			<Card.Content><Chart option={verdicts} streaming label="Packets passed, blocked and would-block, a second, over the last minute" /></Card.Content>
		</Card.Root>

		<Card.Root class="min-w-0">
			<Card.Header>
				<Card.Title>What stopped them</Card.Title>
				<Card.Description>Every packet a policy stopped, or would have in shadow mode.</Card.Description>
			</Card.Header>
			<Card.Content>
				{#if stoppedTotal > 0}
					<Chart option={stops} label="Packets dropped, reset and would-block, as parts of all that were stopped" />
				{:else}
					<p class="text-muted-foreground grid h-56 place-items-center rounded-lg border border-dashed text-sm">Nothing has been stopped.</p>
				{/if}
			</Card.Content>
		</Card.Root>
	</div>

	{#if several}
		<Card.Root class="min-w-0">
			<Card.Header>
				<Card.Title>Packets a second, by firewall</Card.Title>
				<Card.Description>What reached each one, one on another: the top edge is all of them.</Card.Description>
			</Card.Header>
			<Card.Content><Chart option={byFirewall} streaming label="Packets a second reaching each firewall, stacked, over the last minute" /></Card.Content>
		</Card.Root>
	{/if}

	<div class="grid gap-5 lg:grid-cols-2">
		<Card.Root class="min-w-0">
			<Card.Header>
				<Card.Title>Time to decide a packet</Card.Title>
				<Card.Description>
					{#if decide.half}Half took under {decide.half}, and 99 in 100 under {decide.most}.{:else}No packet has been timed yet.{/if}
				</Card.Description>
			</Card.Header>
			<Card.Content><Chart option={decide.option} label="How many packets took each length of time to decide" /></Card.Content>
		</Card.Root>

		<Card.Root class="min-w-0">
			<Card.Header>
				<Card.Title>Packets by rule</Card.Title>
				<Card.Description>The packets each named rule decided{several ? ', by firewall' : ''}: the busiest twelve.</Card.Description>
			</Card.Header>
			<Card.Content>
				{#if rules.any}
					<div style:height={rules.height}><Chart option={rules.decided} class="h-full" label="Packets decided by each rule" /></div>
				{:else}
					<p class="text-muted-foreground grid h-56 place-items-center rounded-lg border border-dashed text-sm">No policy in place names a rule.</p>
				{/if}
			</Card.Content>
		</Card.Root>
	</div>

	<div class="grid gap-5 lg:grid-cols-2">
		<Card.Root class="min-w-0">
			<Card.Header>
				<Card.Title>Deciding time, against the clock</Card.Title>
				<Card.Description>The last minute as the page watched it: each column is a second, each row a length of time, and the stronger a cell, the more packets took that long then.</Card.Description>
			</Card.Header>
			<Card.Content>
				{#if decideHeat.any}
					<Chart option={decideHeat.option} label="Packets by how long deciding took, for each second the page has watched" />
				{:else}
					<p class="text-muted-foreground grid h-56 place-items-center rounded-lg border border-dashed text-sm">It fills as the page watches: a column a second.</p>
				{/if}
			</Card.Content>
		</Card.Root>

		<Card.Root class="min-w-0">
			<Card.Header>
				<Card.Title>Packets, second by second</Card.Title>
				<Card.Description>{several ? 'A row a firewall, over the last minute.' : 'A row a minute, for as long as this page has watched, up to ten.'} The stronger a cell, the more packets that second.</Card.Description>
			</Card.Header>
			<Card.Content><div style:height={field.height}><Chart option={field.option} class="h-full" label="Packets a second, as a grid of seconds" /></div></Card.Content>
		</Card.Root>
	</div>

	{#if several || paths.any}
		<div class="grid gap-5 lg:grid-cols-2">
			{#if several}
				<Card.Root class="min-w-0">
					<Card.Header>
						<Card.Title>The firewalls, side by side</Card.Title>
						<Card.Description>What each does in a second, over the last minute. Every spoke has its own scale: its end is the busiest firewall.</Card.Description>
					</Card.Header>
					<Card.Content><Chart option={compared} class="h-72" label="Each firewall's packets, flows, payload read, blocked and would-block a second" /></Card.Content>
				</Card.Root>
			{/if}
			{#if paths.any}
				<Card.Root class="min-w-0">
					<Card.Header>
						<Card.Title>Where a rule's packets came through</Card.Title>
						<Card.Description>From the firewall, through the policy, to the rule that decided them. A band is as wide as its packets.</Card.Description>
					</Card.Header>
					<Card.Content><Chart option={paths.option} class="h-72" label="Packets decided by a rule, from firewall through policy to rule" /></Card.Content>
				</Card.Root>
			{/if}
		</div>
	{/if}

	<div class="grid gap-5 lg:grid-cols-3">
		<Card.Root class="min-w-0">
			<Card.Header>
				<Card.Title>Payload read</Card.Title>
				<Card.Description>Bytes the policies searched, a second.</Card.Description>
			</Card.Header>
			<Card.Content><Chart option={scanned} class="h-44" streaming label="Bytes of payload searched a second, over the last minute" /></Card.Content>
		</Card.Root>

		<Card.Root class="min-w-0">
			<Card.Header>
				<Card.Title>New flows</Card.Title>
				<Card.Description>Connections first seen, a second.</Card.Description>
			</Card.Header>
			<Card.Content><Chart option={flows} class="h-44" streaming label="Flows first seen a second, over the last minute" /></Card.Content>
		</Card.Root>

		<Card.Root class="min-w-0">
			<Card.Header>
				<Card.Title>What a rule costs</Card.Title>
				<Card.Description>The time one run of each rule takes.</Card.Description>
			</Card.Header>
			<Card.Content>
				{#if rules.any}
					<Chart option={rules.cost} class="h-44" label="The time one run of each rule takes" />
				{:else}
					<p class="text-muted-foreground grid h-44 place-items-center rounded-lg border border-dashed text-sm">No rule has run.</p>
				{/if}
			</Card.Content>
		</Card.Root>
	</div>
{/if}
