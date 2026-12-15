<script lang="ts">
	// A plan or a deploy, read from what Ansible prints as it prints it. With
	// two machines it is two rows; with two hundred it is still a few: machines
	// that came out the same way are one row, what needs looking at is first,
	// and the ones with nothing to say are a count. The text itself is a click
	// away, and is what is shown when it could not be read.
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import { came, read, type Host, type Step } from '#lib/webconfig/ansible.js';
	import { config } from '#lib/webconfig/config.svelte.js';

	let { output, running }: { output: string; running: string } = $props();

	type Is = ReturnType<typeof came>;
	const run = $derived(read(output));
	const plan = $derived(run.kind === 'plan');

	// What pfw ran on the machine, or would: the role says so in one task.
	const commands = (host: Host) => host.steps.filter((step) => step.task === 'Say what was done').flatMap((step) => step.said).filter((line) => line.startsWith('pfw '));
	const differs = (host: Host) => host.steps.flatMap((step) => step.diff).filter((line) => /^[+-]/.test(line));
	// The other things a deploy does to a machine, said as what they are.
	const DONE: Record<string, [string, string]> = {
		'Install what pfw needs of the system': ['What pfw needs of the system was installed', ''],
		'Install pfw': ['pfw was installed', 'pfw would be installed'],
		'Log the machine in to yeet': ['Logged in to yeet', 'Would be logged in to yeet'],
		// A plan says this in its own note, with the versions.
		"Move the machine to the fleet's pfw": ["Moved to the pfw the fleet is kept with", ''],
		'Fit the interfaces to pfw': ['The interfaces were fit to pfw', 'The interfaces would be fit to pfw'],
		'Make the control page match': ['Routes for a served control page were set', 'Routes for a served control page would be set'],
		'Make the census match': ['The census was set', 'The census would be set'],
		'Keep the change': ['The change passed its checks and was kept', ''],
		'Undo the change now': ['The change was rolled back', '']
	};
	const also = (host: Host) =>
		host.steps
			.filter((step) => step.outcome === 'changed' && DONE[step.task])
			.map((step) => DONE[step.task][plan ? 1 : 0])
			.filter(Boolean);
	// What the role says of a machine: its notes that count it as changed
	// (it would be set up, or moved to another pfw) are said as well.
	const notes = (host: Host) =>
		host.steps
			.filter((step) => (step.outcome === 'ok' || (step.outcome === 'changed' && step.task.startsWith('Say '))) && step.said.length && step.task !== 'Say what was done')
			.flatMap((step) => step.said)
			.filter((line) => line !== 'nothing to change');
	const failures = (host: Host) => host.steps.filter((step) => step.outcome === 'failed' || step.outcome === 'unreachable');

	// Machines that came out the same way are told once. A message that names
	// its machine is the same message with the name taken out.
	const nameless = (host: Host, text: string) => text.split(host.name).join('it');
	type Told = { is: Is; failed: { step: Step; said: string[] }[]; also: string[]; diff: string[]; ran: string[]; notes: string[] };
	function tell(host: Host): Told {
		return {
			is: came(host, run),
			failed: failures(host).map((step) => ({ step, said: step.said.map((line) => nameless(host, line)) })),
			also: also(host),
			diff: differs(host),
			ran: commands(host),
			notes: notes(host).map((line) => nameless(host, line))
		};
	}
	const ORDER: Is[] = ['failed', 'unreachable', 'running', 'changed', 'same'];
	const groups = $derived.by(() => {
		const found = new Map<string, { told: Told; hosts: Host[] }>();
		for (const host of run.hosts) {
			const told = tell(host);
			const key = JSON.stringify([told.is, told.failed.map((each) => [each.step.task, each.said, each.step.stderr]), told.also, told.diff, told.ran, told.notes]);
			const group = found.get(key);
			if (group) group.hosts.push(host);
			else found.set(key, { told, hosts: [host] });
		}
		for (const group of found.values()) group.hosts.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
		return [...found.values()].sort((a, b) => ORDER.indexOf(a.told.is) - ORDER.indexOf(b.told.is) || b.hosts.length - a.hosts.length);
	});
	const count = (is: Is) => run.hosts.filter((host) => came(host, run) === is).length;
	const bad = $derived(count('failed') + count('unreachable'));
	// It failed, and nothing read says where: the text has to be looked at.
	const unexplained = $derived(run.ended?.ok === false && bad === 0 && run.errors.length === 0);

	// Which outcomes are shown, and which machines by name.
	let only = $state<Is | null>(null);
	let search = $state('');
	const wanted = (host: Host) => !search.trim() || host.name.toLowerCase().includes(search.trim().toLowerCase());
	const shown = $derived(
		groups
			.filter((group) => !only || group.told.is === only)
			.map((group) => ({ ...group, hosts: group.hosts.filter(wanted) }))
			.filter((group) => group.hosts.length > 0)
	);

	const LABEL = $derived<Record<Is, string>>({
		failed: 'failed',
		unreachable: 'unreachable',
		running: 'running',
		changed: plan ? 'would change' : 'changed',
		same: plan ? 'nothing to change' : 'as it was'
	});
	const TONE: Record<Is, string> = {
		failed: 'bg-destructive',
		unreachable: 'bg-destructive',
		running: 'bg-caution animate-pulse',
		changed: 'bg-caution',
		same: 'bg-good'
	};

	// A group with nothing to tell is a line; one with something is open.
	const quiet = (told: Told) => !told.failed.length && !told.also.length && !told.diff.length && !told.ran.length && !told.notes.length;
	let names = $state<Record<number, boolean>>({});
	// One machine's steps, looked at closely.
	let stepped = $state<Host | null>(null);
	const dot = (step: Step) =>
		step.outcome === 'ok' ? 'bg-good' : step.outcome === 'changed' ? 'bg-caution' : step.rescued ? 'bg-muted-foreground' : 'bg-destructive';

	let raw = $state(false);
	let printed = $state<HTMLPreElement | null>(null);
	$effect(() => {
		void output;
		if (printed) printed.scrollTop = printed.scrollHeight;
	});

	// The machines of a row, as a limit for the next plan or deploy.
	const again = (hosts: Host[]) => (config.limit = hosts.map((host) => host.name).join(','));
</script>

<div class="grid gap-3">
	<div class="flex flex-wrap items-center gap-x-3 gap-y-2">
		{#if !run.ended}
			<span class="bg-caution size-2 animate-pulse rounded-full"></span>
			<span class="text-sm font-medium">{running === 'plan' ? 'Planning' : 'Deploying'}…</span>
			<span class="text-muted-foreground max-w-80 truncate text-sm">{run.task}</span>
		{:else if run.ended.ok}
			<span class="bg-good size-2 rounded-full"></span>
			<span class="text-sm font-medium">{plan ? 'The plan' : 'The deploy'} finished</span>
		{:else}
			<span class="bg-destructive size-2 rounded-full"></span>
			<span class="text-sm font-medium">{plan ? 'The plan' : 'The deploy'} failed{bad ? ` on ${bad} ${bad === 1 ? 'machine' : 'machines'}` : ''}</span>
		{/if}

		<!-- The outcomes, each a count and a filter. -->
		<div class="flex flex-wrap gap-1">
			{#each ORDER as is (is)}
				{#if count(is)}
					<button
						type="button"
						aria-pressed={only === is}
						class="flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs transition-colors {only === is ? 'bg-muted border-foreground/40' : 'hover:bg-muted/60'}"
						onclick={() => (only = only === is ? null : is)}
					>
						<span class="size-1.5 rounded-full {TONE[is]}"></span><span class="tabular-nums">{count(is)}</span>
						{LABEL[is]}
					</button>
				{/if}
			{/each}
		</div>

		<div class="ml-auto flex items-center gap-2">
			{#if run.hosts.length > 6}
				<Input class="h-8 w-44 font-mono text-xs" placeholder="find a machine" aria-label="Find a machine" bind:value={search} />
			{/if}
			<Button size="sm" variant="ghost" onclick={() => (raw = !raw)}>{raw ? 'Hide' : 'Show'} Ansible's output</Button>
		</div>
	</div>

	{#if run.errors.length}
		<Alert.Root variant="destructive">
			<CircleAlertIcon />
			<Alert.Title>Ansible could not run the {plan ? 'plan' : 'deploy'}</Alert.Title>
			<Alert.Description><pre class="font-mono text-xs whitespace-pre-wrap">{run.errors.join('\n')}</pre></Alert.Description>
		</Alert.Root>
	{/if}
	{#if unexplained}
		<Alert.Root variant="destructive">
			<CircleAlertIcon />
			<Alert.Title>It failed, and what it printed does not say on which machine</Alert.Title>
			<Alert.Description>What Ansible printed is below, whole.</Alert.Description>
		</Alert.Root>
	{/if}

	<div class="divide-y rounded-lg border empty:hidden">
		{#each shown as group, at (at)}
			{@const { told, hosts } = group}
			{@const many = hosts.length > 1}
			<div class="grid gap-2 px-3 py-2.5 {told.is === 'failed' || told.is === 'unreachable' ? 'bg-destructive/5' : ''}">
				<div class="flex flex-wrap items-center gap-x-2.5 gap-y-1">
					<span class="size-2 shrink-0 rounded-full {TONE[told.is]}"></span>
					{#if many}
						<button type="button" class="text-sm font-medium hover:underline" aria-expanded={!!names[at]} onclick={() => (names[at] = !names[at])}>
							{hosts.length} machines {names[at] ? '▴' : '▾'}
						</button>
					{:else}
						<button type="button" class="font-mono text-sm font-medium hover:underline" onclick={() => (stepped = stepped === hosts[0] ? null : hosts[0])}>{hosts[0].name}</button>
					{/if}
					<span class="text-muted-foreground text-xs">{LABEL[told.is]}</span>
					{#if told.is === 'running'}<span class="text-muted-foreground max-w-72 truncate text-xs">{hosts[0].steps.at(-1)?.task}</span>{/if}
					{#if !many || !names[at]}
						{#if many}<span class="text-muted-foreground max-w-[32rem] truncate font-mono text-xs">{hosts.map((host) => host.name).join(' ')}</span>{/if}
					{/if}
					{#if run.ended && told.is !== 'same'}
						<button type="button" class="text-muted-foreground hover:text-foreground ml-auto text-xs" title="Set the limit above to {many ? 'these machines' : 'this machine'}" onclick={() => again(hosts)}>
							limit to {many ? 'these' : 'it'}
						</button>
					{/if}
				</div>

				{#if many && names[at]}
					<div class="flex flex-wrap gap-1 pl-4">
						{#each hosts as host (host.name)}
							<button
								type="button"
								class="rounded-md border px-1.5 py-0.5 font-mono text-xs {stepped === host ? 'bg-muted border-foreground/40' : 'hover:bg-muted/60'}"
								title="Its steps"
								onclick={() => (stepped = stepped === host ? null : host)}>{host.name}</button
							>
						{/each}
					</div>
				{/if}

				{#if !quiet(told)}
					<div class="grid gap-2 pl-4">
						{#each told.failed as { step, said } (step)}
							<div class="grid gap-0.5 text-sm">
								<p>
									<span class="{step.rescued ? 'text-muted-foreground' : 'text-destructive'} font-medium">{step.task}</span>
									{#if step.outcome === 'unreachable'}<span class="text-muted-foreground"> · could not be reached</span>{/if}
									{#if step.retried}<span class="text-muted-foreground"> · tried {step.retried + 1} times</span>{/if}
									{#if step.rescued}<span class="text-muted-foreground"> · the deploy went on to undo the change</span>{/if}
								</p>
								<!-- One machine is told in its own words; several, with the name taken out. -->
								{#each many ? said : step.said as line (line)}<p>{line}</p>{/each}
								{#if step.stderr}<pre class="bg-muted/50 mt-1 overflow-auto rounded-md p-2 font-mono text-xs whitespace-pre-wrap">{step.stderr}</pre>{/if}
							</div>
						{/each}
						{#if told.also.length}<p class="text-sm">{told.also.join('. ')}.</p>{/if}
						{#if told.diff.length || told.ran.length}
							<div class="grid gap-2 lg:grid-cols-2">
								{#if told.diff.length}
									<pre class="bg-muted/50 overflow-auto rounded-md p-2 font-mono text-xs" title={plan ? 'What would change on the firewall' : 'What changed on the firewall'}>{#each told.diff as line, i (i)}<span
												class={line.startsWith('+') ? 'text-good' : 'text-destructive'}>{line}
</span>{/each}</pre>
								{/if}
								{#if told.ran.length}
									<pre class="bg-muted/50 text-muted-foreground overflow-auto rounded-md p-2 font-mono text-xs" title={plan ? 'What a deploy would run' : 'What the deploy ran'}>{told.ran.join('\n')}</pre>
								{/if}
							</div>
						{/if}
						{#each many ? told.notes : notes(hosts[0]) as line (line)}<p class="text-muted-foreground text-sm">{line}</p>{/each}
					</div>
				{/if}

				{#if stepped && hosts.includes(stepped)}
					<ol class="bg-muted/40 ml-4 grid gap-0.5 rounded-md p-2">
						<li class="text-muted-foreground pb-1 text-xs">Every step on <span class="text-foreground font-mono">{stepped.name}</span></li>
						{#each stepped.steps.filter((step) => step.outcome !== 'skipped') as step, i (i)}
							<li class="flex items-baseline gap-2 text-xs">
								<span class="size-1.5 shrink-0 translate-y-[-1px] rounded-full {dot(step)}"></span>
								<span class={step.outcome === 'failed' && !step.rescued ? 'text-destructive' : ''}>{step.task}</span>
								<span class="text-muted-foreground">{step.outcome}{step.on ? `, from ${step.on}` : ''}{step.retried ? `, after ${step.retried} more tries` : ''}</span>
							</li>
						{/each}
					</ol>
				{/if}
			</div>
		{/each}
	</div>
	{#if run.hosts.length && shown.length === 0}
		<p class="text-muted-foreground text-sm">No machine matches.</p>
	{/if}

	{#if run.warnings.length && run.ended}
		<p class="text-muted-foreground text-xs">Ansible warned: {run.warnings.join(' · ')}</p>
	{/if}

	{#if raw || unexplained || (run.hosts.length === 0 && !run.errors.length)}
		<pre bind:this={printed} class="bg-muted/50 max-h-[32rem] overflow-auto rounded-lg border p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">{output}</pre>
	{/if}
</div>
