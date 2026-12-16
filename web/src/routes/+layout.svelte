<script lang="ts">
	import './control.css';
	import favicon from '#lib/favicon.svg?raw';
	import { ModeWatcher } from 'mode-watcher';
	import { Toaster } from '#lib/components/ui/sonner/index.js';
	import Confirm from '#lib/components/Confirm.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<svelte:head>
	<title>pfw</title>
	<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,{encodeURIComponent(favicon)}" />
</svelte:head>

<ModeWatcher />
<Toaster position="bottom-right" />
<Confirm />

{@render children()}
