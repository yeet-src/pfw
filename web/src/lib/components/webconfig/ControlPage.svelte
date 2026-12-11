<script lang="ts">
	import * as Card from '#lib/components/ui/card/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { config, selectField, type Fleet } from '#lib/webconfig/config.svelte.js';

	let { fleet }: { fleet: Fleet } = $props();

	const served = $derived(fleet.machines.find((machine) => machine.name === fleet.control));

	const serve = (machine: string) =>
		config.act(machine ? `${machine} serves the control page` : 'No machine serves the control page', '/api/control', { machine });
	const immutable = (on: boolean) =>
		config.act(on ? 'The control page will change nothing' : 'The control page can change firewalls', '/api/immutable', { on });
</script>

<Card.Root class="min-w-0">
	<Card.Header>
		<Card.Title>The control page</Card.Title>
		<Card.Description>
			The control page shows the firewalls as they run and changes them. This page writes the fleet's files and does not serve it: one machine's pfw
			serves the control page for every firewall of the fleet. The others then listen for it, on the address <code>inventory/</code> has for them,
			with no login: let only that machine reach port 9477 there. Both settings take effect on the next deploy.
		</Card.Description>
	</Card.Header>
	<Card.Content class="grid gap-5">
		<div class="grid gap-1.5">
			<Label for="served">Served by</Label>
			<select id="served" class="{selectField} w-72" value={fleet.control} disabled={config.busy} onchange={(event) => serve(event.currentTarget.value)}>
				<option value="">no machine</option>
				{#each fleet.machines as machine (machine.name)}<option value={machine.name}>{machine.name}</option>{/each}
			</select>
			{#if served}
				<p class="text-muted-foreground max-w-prose text-xs">
					After a deploy, open it through SSH: <code>ssh -L 7777:127.0.0.1:7777 {served.where.replace(/:\d+$/, '')}</code>, then
					<a class="underline" href="http://127.0.0.1:7777/" target="_blank" rel="noreferrer">http://127.0.0.1:7777/</a>.
				</p>
			{/if}
		</div>
		<div class="grid gap-1.5">
			<label class="flex items-center gap-2 text-sm font-medium">
				<input type="checkbox" checked={fleet.immutable} disabled={config.busy} onchange={(event) => immutable(event.currentTarget.checked)} />
				Immutable mode: the control page changes nothing
			</label>
			<p class="text-muted-foreground max-w-prose text-xs">
				A firewall is then changed by a commit to this repository and the deploy of it, so every change has an author, a review and a deploy run to its name.
			</p>
		</div>
	</Card.Content>
</Card.Root>
