<script lang="ts">
	// How long a change is on trial: undone after that long unless it is kept.
	let { value = $bindable('10m'), id }: { value: string; id?: string } = $props();

	const SPANS = [['1m', '1 minute'], ['5m', '5 minutes'], ['10m', '10 minutes'], ['1h', '1 hour']];
</script>

<select
	{id}
	bind:value
	class="border-input bg-background focus-visible:ring-ring/50 select-field h-9 w-full rounded-md border pl-2.5 text-sm shadow-xs outline-none focus-visible:ring-3 dark:bg-input/30"
>
	{#each SPANS as [span, label] (span)}
		<option value={span}>On trial: undone in {label} unless kept</option>
	{/each}
	<option value="">At once, with no trial</option>
</select>
