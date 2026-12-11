<script lang="ts">
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import RunView from '#lib/components/webconfig/RunView.svelte';
	import { config, type Fleet } from '#lib/webconfig/config.svelte.js';
	import { confirm } from '#lib/confirm.svelte.js';
	import { live } from '#lib/webconfig/live.svelte.js';

	let { fleet }: { fleet: Fleet } = $props();

	let message = $state('fleet: what webconfig changed');

	// The yeet key a deploy sets machines up with: typed here, held by the
	// server while it runs, and never shown again.
	let key = $state('');
	async function keyed(event: SubmitEvent) {
		event.preventDefault();
		if (await config.act('The server holds the key until it stops', '/api/key', { key: key.trim() })) key = '';
	}
	const forget = () => config.act('The key is forgotten', '/api/key', { key: '' });
	// The machines a deploy would have to set up, which is when a key matters.
	const unset = $derived(fleet.machines.filter((machine) => ['none', 'logged-out'].includes(live.probed[machine.name]?.state ?? '')).map((machine) => machine.name));

	// What a limit can name: every group and tag, and how many machines each is.
	const places = $derived(
		[...new Set([...fleet.machines.map((machine) => machine.group), ...fleet.machines.flatMap((machine) => machine.tags)])]
			.sort()
			.map((name) => ({ name, count: fleet.machines.filter((machine) => machine.group === name || machine.tags.includes(name)).length }))
	);
	const within = $derived.by(() => {
		const words = config.limit.split(',').map((word) => word.trim()).filter(Boolean);
		if (!words.length) return fleet.machines;
		return fleet.machines.filter((machine) => words.some((word) => word === machine.name || word === machine.group || machine.tags.includes(word)));
	});
	const limited = $derived(within.length);

	// What is not committed, read again whenever that changes.
	let diff = $state('');
	$effect(() => {
		if (fleet.changed.length === 0) {
			diff = '';
			return;
		}
		config.api<{ diff: string }>('GET', '/api/diff').then(
			(answer) => (diff = answer.diff),
			() => {}
		);
	});
	const tone = (line: string) =>
		line.startsWith('+') && !line.startsWith('+++')
			? 'text-good'
			: line.startsWith('-') && !line.startsWith('---')
				? 'text-destructive'
				: line.startsWith('@@') || line.startsWith('diff ') || line.startsWith('index ')
					? 'text-muted-foreground'
					: '';

	const commit = () => config.act((answer) => `Committed ${answer.said}`, '/api/commit', { message });

	// Of the machines a deploy goes to, those it would install pfw on or log in.
	const sets = $derived(within.map((machine) => machine.name).filter((name) => unset.includes(name)));
	// And those it would move to the pfw the fleet is kept with: a restart.
	const moves = $derived(
		within.filter((machine) => {
			const has = live.seen[machine.name]?.version;
			return !!fleet.version && !!has && has !== 'dev' && has !== fleet.version;
		})
	);
	const named = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', '));

	function deploy() {
		const setup = sets.length
			? ` It sets up ${named(sets)}: installs pfw where there is none and logs ${sets.length === 1 ? 'it' : 'them'} in to yeet, with ${fleet.key ? 'the key the server holds' : 'a key, which the server does not hold yet'}.`
			: '';
		const moving = moves.length
			? ` It moves ${named(moves.map((machine) => machine.name))} to pfw ${fleet.version}, which restarts ${moves.length === 1 ? 'its firewall' : 'their firewalls'}: unfiltered for some seconds.`
			: '';
		confirm({
			title: `Deploy to ${config.limit.trim() || 'every machine'}?`,
			description:
				(fleet.changed.length
					? `A deploy sends what is committed. ${fleet.changed.length} changed files are not, and will not be deployed.`
					: 'The canaries first, then every other machine a quarter at a time. A change that enforces is on trial, and undone if a health check fails.') + setup +
				moving,
			action: 'Deploy',
			run: () => config.run('deploy', config.limit.trim(), config.adopt)
		});
	}

</script>

<Card.Root class="min-w-0">
	<Card.Header>
		<Card.Title>Not committed</Card.Title>
		<Card.Description>Every change made here is written to the fleet's files as it is made. A deploy sends what is committed, so commit first.</Card.Description>
	</Card.Header>
	<Card.Content class="grid gap-3">
		{#if fleet.changed.length}
			<div class="flex flex-wrap gap-1.5">
				{#each fleet.changed as change (change.file)}
					<Badge variant="secondary" class="font-mono">{change.how === '??' ? 'new' : change.how} {change.file}</Badge>
				{/each}
			</div>
			{#if diff}
				<pre class="bg-muted/50 max-h-96 overflow-auto rounded-lg border p-3 font-mono text-xs leading-relaxed">{#each diff.split('\n') as line, at (at)}<span class={tone(line)}>{line}
</span>{/each}</pre>
			{/if}
			<form class="flex flex-wrap gap-2" onsubmit={(event) => (event.preventDefault(), commit())}>
				<Input class="min-w-64 flex-1 font-mono" aria-label="What the commit says" bind:value={message} />
				<Button type="submit" disabled={config.busy}>Commit</Button>
			</form>
		{:else}
			<p class="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">
				Nothing: the files are as committed{fleet.commit ? `, at ${fleet.commit}` : ''}.
			</p>
		{/if}
	</Card.Content>
</Card.Root>

<Card.Root class="min-w-0">
	<Card.Header>
		<Card.Title>Plan and deploy</Card.Title>
		<Card.Description>A plan says what a deploy would change and changes nothing. Both are run with Ansible, from this fleet's directory, on the machine that serves this page.</Card.Description>
	</Card.Header>
	<Card.Content class="grid gap-3">
		{#if !fleet.ansible}
			<Alert.Root>
				<TriangleAlertIcon />
				<Alert.Title>Ansible is not installed on the machine that serves this page</Alert.Title>
				<Alert.Description><code>sudo apt install ansible-core</code>, or <code>pipx install ansible-core</code>.</Alert.Description>
			</Alert.Root>
		{/if}
		<div class="grid gap-1.5">
			<div class="flex flex-wrap items-center gap-2">
				<Input class="min-w-64 flex-1 font-mono" list="limits" placeholder="every machine" aria-label="Which machines: hosts, groups or tags, with commas" bind:value={config.limit} />
				<datalist id="limits">
					{#each places as place (place.name)}<option value={place.name}>{place.count} machines</option>{/each}
					{#each fleet.machines as machine (machine.name)}<option value={machine.name}></option>{/each}
				</datalist>
				<Button variant="outline" disabled={!fleet.ansible || !!config.running} onclick={() => config.run('plan', config.limit.trim(), config.adopt)}>
					{config.running === 'plan' ? 'Planning…' : 'Plan'}
				</Button>
				<Button disabled={!fleet.ansible || !!config.running} onclick={deploy}>{config.running === 'deploy' ? 'Deploying…' : 'Deploy'}</Button>
			</div>
			<label class="flex items-center gap-2 text-sm" title="A deploy stops at a machine marked as another fleet's. Ticked, it marks the machine as this fleet's and goes on.">
				<input type="checkbox" bind:checked={config.adopt} />
				Take over machines that belong to another fleet
			</label>
			<div class="flex flex-wrap items-center gap-1 text-xs">
				<span class="text-muted-foreground mr-1">{limited} of {fleet.machines.length} {fleet.machines.length === 1 ? 'machine' : 'machines'}:</span>
				<button type="button" class="rounded-full border px-2 py-0.5 {config.limit.trim() ? 'text-muted-foreground hover:text-foreground' : 'bg-muted border-foreground/40'}" onclick={() => (config.limit = '')}>every machine</button>
				{#each places.slice(0, 12) as place (place.name)}
					<button
						type="button"
						class="rounded-full border px-2 py-0.5 font-mono {config.limit.trim() === place.name ? 'bg-muted border-foreground/40' : 'text-muted-foreground hover:text-foreground'}"
						onclick={() => (config.limit = place.name)}>{place.name} <span class="font-sans tabular-nums">{place.count}</span></button
					>
				{/each}
			</div>
		</div>

		<!-- The key matters when a machine has no pfw: it is out of the way until then. -->
		<details class="rounded-lg border px-3 py-2" open={unset.length > 0 && !fleet.key}>
			<summary class="cursor-pointer text-sm">
				<span class="font-medium">yeet API key</span>
				<span class="text-muted-foreground ml-2 text-xs">
					{#if fleet.key}held by the server{:else if unset.length}{unset.length} {unset.length === 1 ? 'machine needs' : 'machines need'} it to be set up: {unset.slice(0, 4).join(', ')}{unset.length > 4 ? '…' : ''}{:else}no machine asked needs it{/if}
				</span>
			</summary>
			<form class="grid gap-1.5 pt-2" onsubmit={keyed}>
				<div class="flex flex-wrap items-center gap-2">
					{#if fleet.key}
						<span class="bg-good/15 rounded-md px-2.5 py-1.5 text-sm">The server holds a key</span>
						<Button type="button" variant="ghost" disabled={config.busy} onclick={forget}>Forget it</Button>
					{:else}
						<Input id="key" class="w-80 font-mono" type="password" autocomplete="off" aria-label="yeet API key" placeholder="for machines with no pfw yet" bind:value={key} />
						<Button type="submit" variant="outline" disabled={config.busy || !key.trim()}>Hold it</Button>
					{/if}
				</div>
				<p class="text-muted-foreground max-w-prose text-xs">
					A deploy installs pfw on a machine that has none, and logs it in to yeet, with this key. It is kept in the server's memory until the server stops: in
					no file, and not in the fleet.
				</p>
			</form>
		</details>
		{#if config.output}
			<RunView output={config.output} running={config.running} />
		{/if}
	</Card.Content>
</Card.Root>
