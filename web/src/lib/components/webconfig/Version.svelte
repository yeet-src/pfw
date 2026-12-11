<script lang="ts">
	// Which pfw the fleet is kept with. That one word is the playbooks a
	// deploy runs, the pfw that runs them and the pfw a deploy installs on a
	// machine. A fleet made by an older pfw holds a copy of the playbooks,
	// which is as old as the day it was made: this takes it out.
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { config, type Fleet } from '#lib/webconfig/config.svelte.js';
	import { confirm } from '#lib/confirm.svelte.js';

	let { fleet }: { fleet: Fleet } = $props();

	// A pfw run from its source tree has no version of its own to give.
	let to = $state('');
	const version = $derived(to.trim() || (fleet.pfw !== 'dev' ? fleet.pfw : fleet.version));
	const differs = $derived(!!fleet.version && fleet.pfw !== 'dev' && fleet.version !== fleet.pfw);

	const migrate = () =>
		confirm({
			title: `Keep this fleet with pfw ${version}?`,
			description: `Its copy of pfw's playbooks is taken out (${fleet.copies.join(', ') || 'none'}), its workflows become pfw's, and its files say pfw_version: ${version}. Nothing is committed: the Commit and deploy tab shows what changed.`,
			action: 'Move it over',
			run: () => config.act((answer) => answer.said ?? 'moved over', '/api/migrate', { version })
		});
	const move = () =>
		confirm({
			title: `Move this fleet to pfw ${version}?`,
			description: `Its files say pfw_version: ${version}. Once that is committed and deployed, a deploy runs that pfw's playbooks and moves each machine to it, which restarts its firewall.`,
			action: 'Move it',
			run: () => config.act(`The fleet is kept with pfw ${version}`, '/api/version', { version })
		});
</script>

{#if fleet.copies.length || !fleet.version}
	<Alert.Root>
		<TriangleAlertIcon />
		<Alert.Title>This fleet {fleet.copies.length ? "holds its own copy of pfw's playbooks" : 'does not say which pfw it is kept with'}</Alert.Title>
		<Alert.Description>
			<p>
				{#if fleet.copies.length}
					An older pfw made it, and copied in what a deploy runs ({fleet.copies.join(', ')}). The copy is as old as that day. Kept with a version of pfw, a
					fleet holds its machines and its policies, and a deploy runs that pfw's own playbooks.
				{:else}
					A deploy needs to know: it runs that pfw's playbooks, and installs that pfw on a machine.
				{/if}
			</p>
			<div class="mt-2 flex flex-wrap items-center gap-2">
				<Input class="h-8 w-32 font-mono" placeholder={fleet.pfw !== 'dev' ? fleet.pfw : 'v0.8.1'} aria-label="The pfw version" bind:value={to} />
				<Button size="sm" disabled={config.busy || !version} onclick={migrate}>Keep it with pfw {version || '…'}…</Button>
			</div>
		</Alert.Description>
	</Alert.Root>
{:else if differs}
	<Alert.Root variant="destructive">
		<TriangleAlertIcon />
		<Alert.Title>This fleet is kept with pfw {fleet.version}, and this is pfw {fleet.pfw}</Alert.Title>
		<Alert.Description>
			<p>A plan or a deploy from here is refused. Use that pfw, or move the fleet to this one.</p>
			<div class="mt-2"><Button size="sm" variant="outline" disabled={config.busy} onclick={move}>Move the fleet to pfw {fleet.pfw}…</Button></div>
		</Alert.Description>
	</Alert.Root>
{/if}
