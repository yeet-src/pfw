<script lang="ts">
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import CheckIcon from '@lucide/svelte/icons/check';
	import Field from '#lib/components/webconfig/Field.svelte';
	import MachinePicker from '#lib/components/webconfig/MachinePicker.svelte';
	import RunView from '#lib/components/webconfig/RunView.svelte';
	import { wanted } from '#lib/webconfig/drift.js';
	import { config, hasPolicy, type Fleet } from '#lib/webconfig/config.svelte.js';
	import { confirm } from '#lib/confirm.svelte.js';
	import { live, otherFleet } from '#lib/webconfig/live.svelte.js';

	let { fleet }: { fleet: Fleet } = $props();

	let message = $state('fleet: what webconfig changed');

	// The yeet key a deploy sets machines up with: typed here, held by the
	// server while it runs, and never shown again.
	let key = $state('');
	async function keyed(event: SubmitEvent) {
		event.preventDefault();
		if (await config.act('The key is saved until pfw webconfig stops', '/api/key', { key: key.trim() })) key = '';
	}
	const forget = () => config.act('The key is forgotten', '/api/key', { key: '' });
	// The machines a deploy would have to set up, which is when a key matters.
	const unset = $derived(fleet.machines.filter((machine) => ['none', 'logged-out'].includes(live.probed[machine.name]?.state ?? '')).map((machine) => machine.name));

	// All machines, or the ones chosen. Chosen and none of them is nowhere to
	// go, though to Ansible no limit is every machine: it is never run so.
	let some = $state(!!config.limit.trim());
	$effect(() => {
		if (config.limit.trim()) some = true;
	});
	const within = $derived.by(() => {
		if (!some) return fleet.machines;
		const words = config.limit.split(',').map((word) => word.trim()).filter(Boolean);
		return fleet.machines.filter((machine) => words.some((word) => word === machine.name || word === machine.group || machine.tags.includes(word)));
	});
	const nowhere = $derived(some && within.length === 0);

	// Machines of another fleet's: the ones chosen, under Machines, to be claimed
	// for this one, and the ones a deploy stops at.
	const foreign = $derived(within.filter((machine) => otherFleet(fleet, machine)));
	const claiming = $derived(foreign.filter((machine) => config.claim.includes(machine.name)).map((machine) => machine.name));
	const stops = $derived(foreign.filter((machine) => !config.claim.includes(machine.name)).map((machine) => machine.name));
	// Groups in it that have no policy: a deploy goes through, and pfw then
	// checks nothing there, which nobody means.
	const bare = $derived([...new Set(within.filter((machine) => !hasPolicy(wanted(fleet, machine))).map((machine) => machine.group))]);
	// The machines can be asked from here too, when this tab is the first opened.
	const asked = $derived(fleet.machines.map((machine) => machine.name).join('\n'));
	$effect(() => live.watch(asked.split('\n').filter(Boolean)));

	const FILE: Record<string, string> = { '??': 'New', M: 'Changed', A: 'New', D: 'Removed', R: 'Renamed' };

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
	// And those it would move to the pfw the fleet uses: a restart.
	const moves = $derived(
		within.filter((machine) => {
			const has = live.seen[machine.name]?.version;
			return !!fleet.version && !!has && has !== 'dev' && has !== fleet.version;
		})
	);
	const named = (names: string[]) => (names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', '));

	function deploy() {
		if (nowhere) return;
		const setup = sets.length
			? ` It sets up ${named(sets)}: installs pfw where there is none and logs ${sets.length === 1 ? 'it' : 'them'} in to yeet, with ${fleet.key ? 'your yeet API key' : 'a yeet API key, which you have not given yet'}.`
			: '';
		const moving = moves.length
			? ` It moves ${named(moves.map((machine) => machine.name))} to pfw ${fleet.version}, which restarts ${moves.length === 1 ? 'its firewall' : 'their firewalls'}: unfiltered for some seconds.`
			: '';
		const none = bare.length ? ` ${named(bare)} ${bare.length === 1 ? 'has' : 'have'} no policy, so nothing is checked there.` : '';
		const over = claiming.length ? ` It claims ${named(claiming)} from another fleet.` : '';
		const stop = stops.length ? ` It stops at ${named(stops)}, which ${stops.length === 1 ? 'belongs' : 'belong'} to another fleet.` : '';
		confirm({
			title: `Deploy to ${some || fleet.machines.length === 1 ? named(within.map((machine) => machine.name)) : `all ${fleet.machines.length} machines`}?`,
			description:
				(fleet.changed.length
					? `${fleet.changed.length} changed ${fleet.changed.length === 1 ? 'file is' : 'files are'} not committed, and will not be deployed.`
					: 'It stops at the first machine that fails. A change to a firewall that enforces is undone if the machine fails its checks.') + none + over + stop + setup +
				moving,
			action: 'Deploy',
			run: () => config.run('deploy', config.limit.trim())
		});
	}

</script>

{#if fleet.changed.length}
	<Card.Root class="min-w-0">
		<Card.Header>
			<Card.Title>1. Review and commit</Card.Title>
			<Card.Description>Only committed changes are deployed.</Card.Description>
		</Card.Header>
		<Card.Content class="grid grid-cols-[minmax(0,1fr)] gap-4">
			<ul class="grid gap-1 text-sm">
				{#each fleet.changed as change (change.file)}
					<li class="flex items-baseline gap-3"><span class="text-muted-foreground w-16 shrink-0 text-xs">{FILE[change.how] ?? change.how}</span><span class="font-mono text-xs">{change.file}</span></li>
				{/each}
			</ul>
			{#if diff}
				<details class="min-w-0 text-sm">
					<summary class="text-muted-foreground hover:text-foreground w-fit cursor-pointer">Show the changes</summary>
					<pre class="bg-muted/50 mt-2 max-h-96 overflow-auto rounded-lg border p-3 font-mono text-xs leading-relaxed">{#each diff.split('\n') as line, at (at)}<span class={tone(line)}>{line}
</span>{/each}</pre>
				</details>
			{/if}
			<form class="flex flex-wrap items-end gap-3" onsubmit={(event) => (event.preventDefault(), commit())}>
				<Field class="min-w-64 flex-1" label="Commit message" id="message"><Input id="message" bind:value={message} /></Field>
				<Button type="submit" disabled={config.busy}>Commit</Button>
			</form>
		</Card.Content>
	</Card.Root>
{:else}
	<p class="text-muted-foreground flex items-center gap-2 text-sm"><CheckIcon class="text-good size-4" />Everything is committed{fleet.commit ? `, at ${fleet.commit.split(' ')[0]}` : ''}.</p>
{/if}

<Card.Root class="min-w-0">
	<Card.Header>
		<Card.Title>{fleet.changed.length ? '2. Deploy' : 'Deploy'}</Card.Title>
		<Card.Description>Makes the machines match the settings. A plan shows what would change, and changes nothing.</Card.Description>
	</Card.Header>
	<Card.Content class="grid grid-cols-[minmax(0,1fr)] gap-6">
		{#if !fleet.ansible}
			<Alert.Root>
				<TriangleAlertIcon />
				<Alert.Title>A deploy needs Ansible, which is not installed on the machine this page runs on</Alert.Title>
				<Alert.Description><code>sudo apt install ansible-core</code>, or <code>pipx install ansible-core</code>.</Alert.Description>
			</Alert.Root>
		{/if}

		{#if fleet.machines.length === 0}
			<p class="text-muted-foreground text-sm">There are no machines to deploy to yet. Add one under Machines.</p>
		{:else}
			{#if fleet.machines.length === 1}
				<p class="text-sm"><span class="font-medium">Deploy to</span> {fleet.machines[0].name}</p>
			{:else}
				<MachinePicker {fleet} bind:limit={config.limit} bind:some />
			{/if}

			<!-- The key matters when a machine has no pfw: it is out of the way until then. -->
			{#if fleet.key}
				<p class="flex flex-wrap items-center gap-2 text-sm">
					<CheckIcon class="text-good size-4" />Your yeet API key is ready for machines that need pfw installed.
					<Button size="sm" variant="outline" disabled={config.busy} onclick={forget}>Forget it</Button>
				</p>
			{:else if unset.length}
				<form class="bg-caution/10 border-caution/40 grid gap-3 rounded-lg border p-4" onsubmit={keyed}>
					<Field
						label="yeet API key"
						id="key"
						help="{named(unset)} {unset.length === 1 ? 'needs' : 'need'} pfw installed or logged in to yeet. The deploy does it with this key. It is kept in memory until pfw webconfig stops, and never written to a file."
					>
						<div class="flex flex-wrap gap-2">
							<Input id="key" class="w-80 font-mono" type="password" autocomplete="off" bind:value={key} />
							<Button type="submit" disabled={config.busy || !key.trim()}>Use this key</Button>
						</div>
					</Field>
				</form>
			{/if}

			{#if bare.length}
				<div class="bg-caution/10 border-caution/50 flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm">
					<span>{bare.length === 1 ? 'The group' : 'The groups'} <span class="font-medium">{named(bare)}</span> {bare.length === 1 ? 'has' : 'have'} no policy. pfw will run there and check nothing.</span>
					<Button class="ml-auto" size="sm" variant="outline" onclick={() => config.openGroup(bare[0])}>Choose a policy</Button>
				</div>
			{/if}
			{#if claiming.length}
				<p class="text-sm">Claims <span class="font-medium">{named(claiming)}</span> from another fleet.</p>
			{/if}
			{#if stops.length}
				<div class="bg-caution/10 border-caution/50 flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-sm">
					<span><span class="font-medium">{named(stops)}</span> {stops.length === 1 ? 'belongs' : 'belong'} to another fleet. A deploy stops there unless you claim {stops.length === 1 ? 'it' : 'them'} for this fleet.</span>
					<Button class="ml-auto" size="sm" variant="outline" onclick={() => (config.tab = 'machines')}>Go to Machines</Button>
				</div>
			{/if}

			<div class="flex flex-wrap items-center gap-3">
				<Button variant={fleet.changed.length ? 'outline' : 'default'} disabled={!fleet.ansible || !!config.running || nowhere} onclick={deploy}>{config.running === 'deploy' ? 'Deploying…' : 'Deploy'}</Button>
				<Button variant="outline" disabled={!fleet.ansible || !!config.running || nowhere} onclick={() => config.run('plan', config.limit.trim())}>
					{config.running === 'plan' ? 'Planning…' : 'Plan'}
				</Button>
				{#if nowhere}<span class="text-muted-foreground text-xs">Choose at least one machine.</span>{/if}
			</div>
		{/if}

		{#if config.output}
			<div class="border-t pt-6"><RunView output={config.output} running={config.running} /></div>
		{/if}
	</Card.Content>
</Card.Root>
