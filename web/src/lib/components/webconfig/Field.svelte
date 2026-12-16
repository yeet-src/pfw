<script lang="ts">
	// One thing to fill in: what it is above, and what it does below.
	import type { Snippet } from 'svelte';
	import { Label } from '#lib/components/ui/label/index.js';

	let { label, id, help = '', class: shape = '', children }: { label: string; id: string; help?: string; class?: string; children: Snippet } = $props();
</script>

<div class="grid content-start gap-1.5 {shape}">
	<Label for={id}>{label}</Label>
	{@render children()}
	{#if help}<p class="text-muted-foreground text-xs">{help}</p>{/if}
</div>
