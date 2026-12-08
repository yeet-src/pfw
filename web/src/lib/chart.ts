/* ECharts, with only what the page draws, and the colours it draws in.
 * A canvas does not read the stylesheet, so the palette is said again here:
 * the same values as layout.css, by light and dark.
 */
import { BarChart, HeatmapChart, LineChart, PieChart, RadarChart, SankeyChart } from 'echarts/charts';
import { GridComponent, LegendComponent, RadarComponent, TooltipComponent, VisualMapComponent } from 'echarts/components';
import * as echarts from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import type { EChartsCoreOption } from 'echarts/core';
import type { Firewall } from '#lib/firewall.svelte.js';

echarts.use([LineChart, BarChart, PieChart, HeatmapChart, RadarChart, SankeyChart, GridComponent, TooltipComponent, LegendComponent, VisualMapComponent, RadarComponent, CanvasRenderer]);

export { echarts };
export type Option = EChartsCoreOption;

const INKS = {
	light: { pass: '#257de0', drop: '#f47230', rst: '#ee7fac', shadow: '#6a4ce2', scan: '#00b894', good: '#008a17', caution: '#f2a600', text: '#0a0a0a', muted: '#6b6b6b', line: '#e5e5e5', card: '#ffffff', other: '#a3a3a3' },
	dark: { pass: '#338ced', drop: '#e76624', rst: '#e24d8b', shadow: '#9887ef', scan: '#00a888', good: '#0aac23', caution: '#d28e05', text: '#fafafa', muted: '#a1a1a1', line: '#2e2e2e', card: '#171717', other: '#737373' }
};
export type Ink = (typeof INKS)['light'];
export const inks = (mode: string | undefined): Ink => INKS[mode === 'light' ? 'light' : 'dark'];

// A firewall keeps its colour whichever others are shown beside it: the
// order is the fleet's, and past the last colour the rest are one "others".
const BY_FIREWALL = ['pass', 'drop', 'scan', 'caution', 'rst', 'good', 'shadow'] as const;
export const firewallInk = (ink: Ink, index: number) => (index < BY_FIREWALL.length ? ink[BY_FIREWALL[index]] : ink.other);
export const NAMED = BY_FIREWALL.length;

// What every chart shares: quiet axes, a tooltip that reads as a card, and
// changes that move instead of jumping.
export function base(ink: Ink): Option {
	return {
		animationDuration: 700,
		animationDurationUpdate: 450,
		animationEasing: 'cubicOut',
		animationEasingUpdate: 'cubicOut',
		textStyle: { fontFamily: "'Inter Variable', sans-serif", color: ink.muted },
		tooltip: {
			backgroundColor: ink.card,
			borderColor: ink.line,
			padding: [8, 10],
			textStyle: { color: ink.text, fontSize: 12 },
			extraCssText: 'border-radius: 8px; box-shadow: 0 4px 16px rgb(0 0 0 / 0.18);'
		},
		legend: {
			top: 0,
			left: 0,
			icon: 'roundRect',
			itemWidth: 10,
			itemHeight: 10,
			itemGap: 14,
			textStyle: { color: ink.muted, fontSize: 12 },
			inactiveColor: ink.line
		}
	};
}

export const axis = (ink: Ink) => ({
	axisLine: { lineStyle: { color: ink.line } },
	axisTick: { show: false },
	axisLabel: { color: ink.muted, fontSize: 11 },
	splitLine: { lineStyle: { color: ink.line, type: 'dashed' as const } }
});

/* A speed of several firewalls added together, second by second. Each
 * firewall's history ends at the second its last answer was of, and they do
 * not answer together: added end to end, one answering a second before the
 * other moves every second of the sum, and the whole line shakes. So each
 * value is added at the second it is of. A second not every firewall has
 * answered for yet is null, and drawn when they have; one from before a
 * firewall's history began counts nothing for it.
 */
export function summed(firewalls: Firewall[], name: string) {
	const each = firewalls.flatMap((firewall) => {
		const speed = firewall.metrics?.speeds?.[name];
		return speed === undefined ? [] : [{ speed, at: firewall.at }];
	});
	const end = Math.max(0, ...each.map(({ at }) => at));
	const behind = ({ at }: { at: number }) => Math.round((end - at) / 1000);
	const length = Math.max(0, ...each.map((one) => one.speed.history.length + behind(one)));
	const history = Array.from({ length }, (_, i): number | null => {
		let total = 0;
		for (const one of each) {
			const index = one.speed.history.length - 1 - (length - 1 - i - behind(one));
			if (index >= one.speed.history.length) return null;
			total += one.speed.history[index] ?? 0;
		}
		return total;
	});
	return { now: each.reduce((total, { speed }) => total + speed.now, 0), history, known: each.length > 0 };
}

/* A chart of the last minute streams: it does not wait for an answer and
 * then move, it scrolls all the time, by the browser's clock. Each sample
 * is drawn at the second it is of, and the window the axis shows is moved
 * every frame (Chart.svelte). The window ends a little before now, so a
 * new second arrives beyond its right edge and is scrolled into view.
 */
const EPOCH = Math.floor(Date.now() / 1000) * 1000;
// How far behind now the right edge is: more than an answer takes to come.
const BEHIND = 2.4;
// The seconds a streaming chart shows.
export const SPAN = 55;
// Where the right edge is at `now`, in the seconds the points are drawn at.
export const edge = (now = Date.now()) => (now - EPOCH) / 1000 - BEHIND;
// How long before the right edge that is, to the second.
export const before = (x: number) => Math.max(0, Math.round(edge() - x));

// A history as points in time: `at` is the second the newest is of.
export const sliding = (history: (number | null)[], at: number) =>
	history.map((value, i) => {
		const second = at - (history.length - 1 - i) * 1000;
		return { name: String(second), value: [(second - EPOCH) / 1000, value] };
	});

/* The top of a streaming chart's scale, and the step between its lines.
 * Left to itself the scale follows every second's peak, and the whole chart
 * jumps as it does. This one is a round number a little above the most in
 * view, so it moves only when the traffic changes by a good part.
 */
const ROUND: [number, number][] = [[1, 4], [1.5, 3], [2, 4], [3, 3], [4, 4], [5, 5], [6, 3], [8, 4], [10, 4]];
export function ceiling(values: (number | null | undefined)[]) {
	const most = Math.max(0, ...values.map((value) => value ?? 0)) * 1.15;
	if (most <= 4) return { min: 0, max: Math.max(1, Math.ceil(most)), interval: 1 };
	const power = 10 ** Math.floor(Math.log10(most));
	const [top, parts] = ROUND.find(([top]) => top * power >= most) ?? [10, 4];
	return { min: 0, max: top * power, interval: (top * power) / parts };
}

// A scale of one colour for how much: nothing is the card, the most is the ink.
export const scale = (ink: Ink, color: string, most: number) => ({
	type: 'continuous' as const,
	show: false,
	min: 0,
	max: Math.max(1, most),
	inRange: { color: [ink.card, color] }
});

// One colour laid over another at that strength, as a colour of its own:
// an area filled with it hides what is behind and still reads as its ink.
export function mixed(over: string, under: string, strength: number) {
	const parts = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
	const [a, b] = [parts(over), parts(under)];
	return `#${a.map((value, i) => Math.round(value * strength + b[i] * (1 - strength)).toString(16).padStart(2, '0')).join('')}`;
}
