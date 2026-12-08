<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import TrialSelect from '#lib/components/TrialSelect.svelte';
	import { fleet } from '#lib/fleet.svelte.js';
	import type { Firewall } from '#lib/firewall.svelte.js';

	// The firewalls that begin enforcing: one, or every one at once.
	let { open = $bindable(false), targets }: { open: boolean; targets: Firewall[] } = $props();

	let span = $state('10m');
	const busy = $derived(targets.some((firewall) => firewall.busy));
	const several = $derived(targets.length > 1);

	async function enforce() {
		await fleet.run(targets, span ? `Enforcing, on trial for ${span}` : 'Enforcing', (ctl) => ctl.enforce({ confirm: span || null }));
		open = false;
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>Enforce the policies{several ? ` on ${targets.map((firewall) => firewall.name).join(' and ')}` : ''}</Dialog.Title>
			<Dialog.Description>
				Verdicts become real: packets a policy drops or resets are stopped. On trial, {several ? 'each firewall' : 'the firewall'}
				goes back to shadow mode by itself unless you keep the change.
			</Dialog.Description>
		</Dialog.Header>
		<div class="grid gap-2">
			<Label for="enforce-trial">When</Label>
			<TrialSelect id="enforce-trial" bind:value={span} />
		</div>
		<Dialog.Footer>
			<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
			<Button disabled={busy} onclick={() => enforce().catch(() => {})}>Enforce</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
