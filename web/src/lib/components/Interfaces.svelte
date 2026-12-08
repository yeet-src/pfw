<script lang="ts">
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { confirm } from '#lib/confirm.svelte.js';
	import type { Interface } from '#lib/ctl.js';
	import type { Firewall } from '#lib/firewall.svelte.js';

	let { firewall }: { firewall: Firewall } = $props();

	const available = $derived(firewall.interfaces?.available ?? []);
	const attached = $derived(firewall.status?.interfaces.map((i) => i.name) ?? firewall.interfaces?.attached ?? []);

	const about = (i: Interface) => (i.loopback ? 'loopback: this machine talking to itself' : i.up ? '' : 'down: nothing arrives here');

	const attach = (i: Interface) => firewall.run(`Attached to ${i.name}`, (ctl) => ctl.attach([i.name])).catch(() => {});

	function detach(i: Interface) {
		const last = attached.length === 1;
		confirm({
			title: `Detach from ${i.name}?`,
			description: last
				? 'It is the only interface pfw is on: with none, nothing is filtered.'
				: `Packets arriving on ${i.name} are no longer seen, and a route that names it stops matching.`,
			action: 'Detach',
			destructive: true,
			run: () => firewall.run(`Detached from ${i.name}`, (ctl) => ctl.detach([i.name]))
		});
	}
</script>

<Card.Root class="min-w-0">
	<Card.Header>
		<Card.Title>Interfaces</Card.Title>
		<Card.Description>pfw sees the packets arriving on the ones it is attached to. Attaching loads the engine again, which can take some seconds.</Card.Description>
	</Card.Header>
	<Card.Content class="grid min-w-0 gap-1">
		{#each available as i (i.index)}
			{@const on = attached.includes(i.name)}
			<div class="flex min-w-0 items-center gap-3 rounded-lg px-2 py-1.5 {on ? 'bg-muted/60' : ''}">
				<span class="size-2 shrink-0 rounded-full {i.up ? 'bg-good' : 'bg-muted-foreground/40'}" title={i.up ? 'up' : 'down'}></span>
				<span class="w-28 shrink-0 truncate font-mono text-sm font-medium">{i.name}</span>
				<span class="min-w-0 flex-1 truncate text-xs" title={about(i)}>
					<span class="text-muted-foreground font-mono">{i.addresses.join(' ')}</span>
					<span class="text-muted-foreground ml-2">{about(i)}</span>
				</span>
				<span class="flex shrink-0 items-center gap-2">
					{#if on}
						<Badge class="bg-good/15 text-foreground">attached</Badge>
						{#if !firewall.immutable}<Button size="sm" variant="ghost" disabled={firewall.busy} onclick={() => detach(i)}>Detach</Button>{/if}
					{:else if !firewall.immutable}
						<Button size="sm" variant="outline" disabled={firewall.busy} onclick={() => attach(i)}>Attach</Button>
					{/if}
				</span>
			</div>
		{:else}
			<p class="text-muted-foreground p-4 text-center text-sm">Asking for the interfaces…</p>
		{/each}
	</Card.Content>
</Card.Root>
