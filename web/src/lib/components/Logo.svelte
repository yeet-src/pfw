<script lang="ts">
	// The flame and the "yeet pfw" wordmark, as pfw.sh draws them: the bitmaps are
	// its Icon.astro and Logo.astro, with the wordmark's fading trail.
	const FLAME = [
		'........X.......',
		'.......XX.......',
		'.......XXX......',
		'......XXXX......',
		'......XXXXX.....',
		'.....XXXXXX..X..',
		'....XXXXXXX..X..',
		'...XXXXXXXXX.XX.',
		'..XXXXXXXXXXXXX.',
		'..XXX..XXXXXXXX.',
		'.XXXXX..XXXXXXXX',
		'.XXXXXX..XXXXXXX',
		'.XXXXX..XXXXXXXX',
		'.XXXX..XX...XXX.',
		'..XXXXXXXXXXXXX.',
		'...XXXXXXXXXXX..',
	];
	// yeet and pfw on the same nine rows: ascender 0-1, x-height 2-6, descender 7-8.
	const YEET = [
		'................X.',
		'................X.',
		'X..X..XX...XX..XXX',
		'X..X.X..X.X..X..X.',
		'X..X.XXXX.XXXX..X.',
		'X..X.X....X.....X.',
		'.XXX..XXX..XXX..XX',
		'...X..............',
		'XXX...............',
	];
	const PFW = [
		'.......XX......',
		'......X........',
		'XXX..XXX..X...X',
		'X..X..X...X...X',
		'X..X..X...X.X.X',
		'X..X..X...X.X.X',
		'XXX...X....X.X.',
		'X..............',
		'X..............',
	];
	// Columns between the two words.
	const GAP = 3;

	// Each horizontal run of pixels is one rect.
	const runs = (bitmap: string[], dx = 0) => bitmap.flatMap((row, y) => [...row.matchAll(/X+/g)].map((run) => ({ x: run.index + dx, y, w: run[0].length })));
	const flame = runs(FLAME);
	const words = [
		{ runs: runs(YEET), tone: '' },
		{ runs: runs(PFW, YEET[0].length + GAP), tone: 'text-[#a88a00] dark:text-[#ffe500]' }
	];
	// Furthest first: the offset in pixels, then the opacity.
	const TRAIL = [
		[1, 0.16],
		[0.5, 0.38]
	];
	const width = YEET[0].length + GAP + PFW[0].length + 1;
	const height = PFW.length + 1;
</script>

{#snippet pixels(drawn: { x: number; y: number; w: number }[])}
	{#each drawn as run (`${run.x} ${run.y}`)}<rect x={run.x} y={run.y} width={run.w} height="1" />{/each}
{/snippet}

<h1 class="flex items-start gap-2" aria-label="yeet pfw">
	<svg class="h-[26px] w-auto" viewBox="0 0 {FLAME.length} {FLAME.length}" aria-hidden="true" fill="currentColor" shape-rendering="crispEdges">{@render pixels(flame)}</svg>
	<svg class="h-8 w-auto" viewBox="0 0 {width} {height}" aria-hidden="true" fill="currentColor" shape-rendering="crispEdges">
		{#each words as word, at (at)}
			<g class={word.tone}>
				{#each TRAIL as [offset, opacity] (offset)}<g {opacity} transform="translate({offset} {offset})">{@render pixels(word.runs)}</g>{/each}
				{@render pixels(word.runs)}
			</g>
		{/each}
	</svg>
</h1>
