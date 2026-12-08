<script lang="ts">
	import { echarts, edge, SPAN, type Option } from '#lib/chart.js';

	/* One chart. A new option is merged into what is drawn, so marks move to
	 * their new values; series are matched by id, and one that left is taken
	 * out. A `streaming` chart is of the last minute: its window is moved
	 * every frame, so it scrolls steadily whenever its samples arrive, and
	 * the seconds under it are written here, where they stand still.
	 */
	let { option, label, class: klass = 'h-56', streaming = false, ticks = true }: { option: Option; label: string; class?: string; streaming?: boolean; ticks?: boolean } = $props();

	let element: HTMLDivElement;
	let chart: ReturnType<typeof echarts.init> | undefined;
	// Where the plot begins and ends inside the element, for the seconds under it.
	let inset = $state({ left: 0, right: 0 });

	const window = () => ({ xAxis: { min: edge() - SPAN, max: edge() } });

	$effect(() => {
		chart = echarts.init(element);
		const watching = new ResizeObserver(() => chart?.resize());
		watching.observe(element);
		let frame = 0;
		if (streaming) {
			const step = () => {
				chart?.setOption(window(), { lazyUpdate: true, silent: true });
				frame = requestAnimationFrame(step);
			};
			frame = requestAnimationFrame(step);
		}
		return () => {
			cancelAnimationFrame(frame);
			watching.disconnect();
			chart?.dispose();
			chart = undefined;
		};
	});

	$effect(() => {
		chart?.setOption(option, { replaceMerge: ['series'] });
		if (!streaming || !chart) return;
		chart.setOption(window(), { lazyUpdate: true, silent: true });
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const rect = (chart as any).getModel().getComponent('grid')?.coordinateSystem?.getRect?.();
		if (rect) inset = { left: Math.round(rect.x), right: Math.round(chart.getWidth() - rect.x - rect.width) };
	});

	const MARKS = [45, 30, 15, 0];
</script>

<div bind:this={element} class="w-full min-w-0 {klass}" role="img" aria-label={label}></div>
{#if streaming && ticks}
	<div class="text-muted-foreground relative mt-1 h-4 text-[11px]" style:margin-left="{inset.left}px" style:margin-right="{inset.right}px" aria-hidden="true">
		{#each MARKS as mark (mark)}
			<span class="absolute top-0 whitespace-nowrap {mark === 0 ? 'right-0' : '-translate-x-1/2'}" style:left={mark === 0 ? undefined : `${((SPAN - mark) / SPAN) * 100}%`}>{mark === 0 ? 'now' : `-${mark}s`}</span>
		{/each}
	</div>
{/if}
