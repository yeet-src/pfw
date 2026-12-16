<script lang="ts">
	// Settings most fleets leave alone: closed, with what they are set to said
	// on the line, so nothing has to be opened to be read.
	import type { Snippet } from 'svelte';
	import ChevronIcon from '@lucide/svelte/icons/chevron-right';

	let { title, says, open = false, children }: { title: string; says: string; open?: boolean; children: Snippet } = $props();
	// svelte-ignore state_referenced_locally
	let opened = $state(open);
</script>

<details class="group/section" bind:open={opened}>
	<summary class="hover:bg-muted/40 flex cursor-pointer list-none items-center gap-3 px-6 py-3.5 text-sm">
		<ChevronIcon class="text-muted-foreground size-4 shrink-0 transition-transform group-open/section:rotate-90" />
		<span class="font-medium">{title}</span>
		<span class="text-muted-foreground ml-auto truncate text-right">{says}</span>
	</summary>
	<div class="grid gap-5 px-6 pt-1 pb-6 sm:pl-13">{@render children()}</div>
</details>
