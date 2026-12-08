<script lang="ts">
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import type { Ctl, Knob } from '#lib/ctl.js';
	import type { Firewall } from '#lib/firewall.svelte.js';
	import { splitName } from '#lib/format.js';

	let { firewall }: { firewall: Firewall } = $props();

	// A policy in several places is one policy: its knobs are listed once.
	const owners = $derived(
		[...new Map((firewall.status?.policies ?? []).map((policy) => [splitName(policy.name).source, policy])).values()].filter(
			(policy) => policy.knobs.length > 0
		)
	);

	// What has been typed and not yet set, by policy and knob.
	let typed = $state<Record<string, string>>({});
	const key = (owner: string, knob: Knob) => `${owner}\n${knob.name}`;

	// Whether it was done: a refusal has been said already.
	const change = (done: string, command: (ctl: Ctl) => Promise<unknown>) =>
		firewall.run(done, command).then(
			() => true,
			() => false
		);

	async function set(owner: string, knob: Knob) {
		const value = (typed[key(owner, knob)] ?? '').trim();
		if (value === '') return;
		if (await change(`${knob.name} = ${value}`, (ctl) => ctl.knobSet(knob.name, value))) delete typed[key(owner, knob)];
	}

	const unset = (knob: Knob) => change(`${knob.name} is back to its default`, (ctl) => ctl.knobUnset(knob.name));
</script>

<Card.Root class="min-w-0">
	<Card.Header>
		<Card.Title>Knobs</Card.Title>
		<Card.Description>The values a policy reads and you may set, without applying it again.</Card.Description>
	</Card.Header>
	<Card.Content class="grid gap-5">
		{#each owners as policy (policy.name)}
			{@const owner = splitName(policy.name).source}
			<div class="grid gap-2">
				<p class="text-muted-foreground font-mono text-xs">{owner}</p>
				{#each policy.knobs as knob (knob.name)}
					{@const id = key(owner, knob)}
					<form class="flex flex-wrap items-center gap-2" onsubmit={(event) => (event.preventDefault(), set(owner, knob))}>
						<Badge class="bg-caution/20 text-foreground font-mono">{knob.name}</Badge>
						<Input
							class="h-8 w-32 font-mono"
							aria-label="{knob.name} of {owner}"
							value={typed[id] ?? String(knob.value)}
							oninput={(event) => (typed[id] = event.currentTarget.value)}
							readonly={firewall.immutable}
						/>
						{#if firewall.immutable}
							<span class="text-muted-foreground text-xs">{knob.set ? 'set' : 'default'}</span>
						{:else if id in typed && typed[id].trim() !== String(knob.value)}
							<Button size="sm" type="submit" disabled={firewall.busy || typed[id].trim() === ''}>Set</Button>
						{:else if knob.set}
							<Button size="sm" variant="ghost" type="button" disabled={firewall.busy} onclick={() => unset(knob)}>Back to {knob.default}</Button>
						{:else}
							<span class="text-muted-foreground text-xs">default</span>
						{/if}
						{#if knob.about}<span class="text-muted-foreground basis-full text-xs sm:basis-auto">{knob.about}</span>{/if}
					</form>
				{/each}
			</div>
		{:else}
			<p class="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">No policy in place declares a knob.</p>
		{/each}
	</Card.Content>
</Card.Root>
