<script lang="ts">
	import '../routes/layout.css';
	import { ModeWatcher } from 'mode-watcher';
	import { Toaster } from '#lib/components/ui/sonner/index.js';
	import Confirm from '#lib/components/Confirm.svelte';
	import type { Snippet } from 'svelte';

	// Typed by hand: the generated ./$types follow the control page's routes,
	// which svelte-check reads, not this page's.
	let { children }: { children: Snippet } = $props();
</script>

<svelte:head>
	<title>pfw fleet configuration</title>
</svelte:head>

<ModeWatcher />
<Toaster position="bottom-right" />
<Confirm />

{@render children()}
