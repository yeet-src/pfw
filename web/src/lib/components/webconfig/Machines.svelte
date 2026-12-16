<script lang="ts">
	// The machines of the fleet, made to be used with many of them: found by
	// name, narrowed to the ones that want looking at, which are first, and
	// changed several at a time. A row is one line; what there is to say of a
	// machine, and to do to it, opens under it.
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import ChevronIcon from '@lucide/svelte/icons/chevron-right';
	import XIcon from '@lucide/svelte/icons/x';
	import PlusIcon from '@lucide/svelte/icons/plus';
	import OwnerAlert from '#lib/components/webconfig/OwnerAlert.svelte';
	import LoginAlert from '#lib/components/webconfig/LoginAlert.svelte';
	import GroupField from '#lib/components/webconfig/GroupField.svelte';
	import Field from '#lib/components/webconfig/Field.svelte';
	import Tailnet from '#lib/components/webconfig/Tailnet.svelte';
	import { config, groupWrong, hasPolicy, selectField, type Fleet, type Machine, type Probe } from '#lib/webconfig/config.svelte.js';
	import { confirm } from '#lib/confirm.svelte.js';
	import { differences, wanted, type Difference } from '#lib/webconfig/drift.js';
	import { live, otherFleet } from '#lib/webconfig/live.svelte.js';

	let { fleet }: { fleet: Fleet } = $props();

	const groups = $derived(fleet.groups.filter((group) => group.kind === 'group').map((group) => group.name));

	// Each machine as it runs now, against what its files say.
	const names = $derived(fleet.machines.map((machine) => machine.name).join('\n'));
	$effect(() => live.watch(names.split('\n').filter(Boolean)));

	// Why a machine's firewall does not answer, and what would mend it.
	function unready(probe: Probe | undefined): { label: string; about: string; mended: boolean } {
		const keyed = fleet.key ? 'The next deploy does it, with the yeet key this page holds.' : 'Give this page a yeet key, under Deploy, and the next deploy does it.';
		switch (probe?.state) {
			case 'none':
				return { label: 'no pfw yet', about: `pfw is not installed on it. ${keyed}${probe.sudo ? '' : ' Its user has no sudo without a password, which the installer needs.'}`, mended: fleet.key && !!probe.sudo };
			case 'logged-out':
				return { label: 'not logged in to yeet', about: `pfw is installed, and the machine is not logged in to yeet. ${keyed}`, mended: fleet.key };
			case 'down':
				return { label: 'pfw is down', about: 'pfw is installed and logged in, and its firewall does not answer: pfw doctor, on the machine, says why.', mended: false };
			case 'no-login':
				return { label: 'SSH login refused', about: `The machine does not take the key a deploy logs in with, for this user. ${probe.why ?? ''}`, mended: false };
			case 'host-key':
				return { label: 'SSH host key differs', about: "Its host key is not the one in the fleet's known_hosts. Remove it and add it again if the machine was rebuilt.", mended: false };
			case 'ready':
				return { label: 'starting', about: 'pfw is there and answers on the machine.', mended: true };
			case undefined:
				return { label: 'checking…', about: 'Its firewall does not answer. Asking the machine why.', mended: true };
			default:
				return { label: 'unreachable', about: probe?.why || 'SSH does not reach it.', mended: false };
		}
	}

	// How a machine is, in one of four: that is what the list is ordered and
	// narrowed by.
	type Is = 'attention' | 'differs' | 'asking' | 'ok';
	type Row = { machine: Machine; is: Is; label: string; about: string; tone: string; differs: Difference[] };
	const rows = $derived(
		fleet.machines.map((machine): Row => {
			const seen = live.seen[machine.name];
			if (otherFleet(fleet, machine)) {
				const taken = config.claim.includes(machine.name);
				return {
					machine,
					is: 'attention',
					label: taken ? 'claimed at the next deploy' : 'belongs to another fleet',
					about: '',
					tone: taken ? 'bg-caution' : 'bg-destructive',
					differs: []
				};
			}
			const waiting = seen?.status?.waiting ?? [];
			if (waiting.length) {
				return {
					machine,
					is: 'attention',
					label: 'not protected',
					about: `pfw runs, and is not attached to ${waiting.map(({ name, reason }) => `${name} (${reason})`).join(', ')}. It keeps trying. pfw doctor, on the machine, says what to do.`,
					tone: 'bg-destructive',
					differs: []
				};
			}
			if (seen?.status) {
				const differs = differences(wanted(fleet, machine), seen.status);
				if (!differs.length && !hasPolicy(wanted(fleet, machine))) {
					return { machine, is: 'attention', label: 'no policy', about: `pfw is running and checks nothing, because the group ${machine.group} has no policy. Choose one under Policies, then deploy.`, tone: 'bg-caution', differs };
				}
				return differs.length
					? { machine, is: 'differs', label: 'differs from its settings', about: 'It does not run what its files say.', tone: 'bg-caution', differs }
					: { machine, is: 'ok', label: 'up to date', about: 'It runs what its files say.', tone: 'bg-good', differs };
			}
			if (!seen) return { machine, is: 'asking', label: 'checking…', about: '', tone: 'bg-muted-foreground/40', differs: [] };
			const why = unready(live.probed[machine.name]);
			return { machine, is: 'attention', label: why.label, about: why.about, tone: why.mended ? 'bg-caution' : 'bg-destructive', differs: [] };
		})
	);
	const ORDER: Is[] = ['attention', 'differs', 'asking', 'ok'];
	const FILTERS: { is: Is | null; label: string }[] = [
		{ is: null, label: 'All' },
		{ is: 'attention', label: 'Needs attention' },
		{ is: 'differs', label: 'Differs' },
		{ is: 'ok', label: 'Up to date' }
	];
	const count = (is: Is | null) => (is ? rows.filter((row) => row.is === is).length : rows.length);

	let search = $state('');
	let only = $state<Is | null>(null);
	let group = $state('');
	const shown = $derived(
		rows
			.filter((row) => !only || row.is === only)
			.filter((row) => !group || row.machine.group === group || row.machine.tags.includes(group))
			.filter((row) => {
				const words = search.toLowerCase().split(/\s+/).filter(Boolean);
				const text = `${row.machine.name} ${row.machine.where} ${row.machine.group} ${row.machine.tags.join(' ')} ${row.label}`.toLowerCase();
				return words.every((word) => text.includes(word));
			})
			.sort((a, b) => ORDER.indexOf(a.is) - ORDER.indexOf(b.is) || a.machine.name.localeCompare(b.machine.name, undefined, { numeric: true }))
	);
	const places = $derived([...new Set([...groups, ...fleet.machines.flatMap((machine) => machine.tags)])].sort());

	// The machine whose row is open, and the ones ticked.
	let open = $state<string | null>(null);
	let ticked = $state<Record<string, boolean>>({});
	const chosen = $derived(fleet.machines.filter((machine) => ticked[machine.name]).map((machine) => machine.name));
	const allShown = $derived(shown.length > 0 && shown.every((row) => ticked[row.machine.name]));
	function tickAll() {
		const to = !allShown;
		for (const row of shown) ticked[row.machine.name] = to;
	}

	// A plan or a deploy for some machines: the limit is set, and the tab shown.
	function run(kind: 'plan' | 'deploy', machines: string[]) {
		config.limit = machines.join(',');
		config.tab = 'deploy';
		if (kind === 'plan') void config.run('plan', config.limit);
	}

	// What runs is kept: written into the machine's group's file, for every
	// machine of the group.
	function keep(machine: Machine, kept: Difference[]) {
		const settings = $state.snapshot(fleet.groups.find((each) => each.name === machine.group));
		if (!settings) return;
		for (const each of kept) each.keep(settings);
		return config.act(`Kept in inventory/group_vars/${machine.group}.yml`, '/api/group', { name: machine.group, settings });
	}

	let tagging = $state('');
	async function tag(machines: string[], event: SubmitEvent) {
		event.preventDefault();
		const name = tagging.trim();
		if (!name || !machines.length) return;
		if (await config.act(`${machines.length === 1 ? machines[0] : `${machines.length} machines`} tagged ${name}`, '/api/hosts/tag', { tag: name, names: machines })) tagging = '';
	}
	const untag = (machine: Machine, name: string) => config.act(`${machine.name} is no longer ${name}`, '/api/hosts/tag', { tag: name, names: [machine.name], on: false });

	function remove(machines: string[]) {
		confirm({
			title: machines.length === 1 ? `Take ${machines[0]} out of the fleet?` : `Take ${machines.length} machines out of the fleet?`,
			description: `${machines.length === 1 ? 'Its file and its SSH host key go. Its firewall is' : 'Their files and SSH host keys go. Their firewalls are'} left as ${machines.length === 1 ? 'it is' : 'they are'}.`,
			action: 'Remove',
			destructive: true,
			run: async () => {
				for (const name of machines) if (!(await config.act(`${name} is out of the fleet`, '/api/hosts/rm', { name }))) break;
				ticked = {};
			}
		});
	}

	// The machine being added.
	let adding = $state<'one' | 'tailnet' | 'aws' | null>(null);
	const FROM = [
		{ id: 'aws', label: 'From AWS' },
		{ id: 'tailnet', label: 'From Tailscale' },
		{ id: 'one', label: 'By address' }
	] as const;
	// More of another fleet's than are listed above the machines: each is asked
	// about in its own row too.
	const crowded = $derived(fleet.machines.filter((machine) => otherFleet(fleet, machine)).length > 5);
	// Finding and narrowing are for a list too long to read at once.
	const long = $derived(fleet.machines.length > 6);
	// Added since the page was opened. Each is asked at once whether it lets a
	// deploy in: an add only writes a file, and goes through either way.
	let fresh = $state<string[]>([]);
	async function check(names: string[]) {
		fresh = [...new Set([...fresh, ...names])];
		await Promise.all(names.map((name) => live.ask(name)));
	}

	let add = $state({ name: '', where: '', group: '', tags: '', canary: false, scan: true });
	async function added(event: SubmitEvent) {
		event.preventDefault();
		const ok = await config.act((answer) => answer.said?.replace(/^✔\s*/, '') || `${add.name} is in the fleet`, '/api/hosts/add', {
			...add,
			group: add.group.trim(),
			tags: add.tags.split(',').map((each) => each.trim()).filter(Boolean)
		});
		if (ok) void check([add.name.trim()]);
		if (ok) add = { name: '', where: '', group: add.group, tags: '', canary: false, scan: true };
	}
</script>

<Card.Root class="min-w-0">
	<Card.Header>
		<Card.Title>Machines</Card.Title>
		<Card.Action>
			<Button size="sm" variant={adding ? 'outline' : 'default'} onclick={() => (adding = adding ? null : 'aws')}>{#if adding}Close{:else}<PlusIcon />Add machines{/if}</Button>
		</Card.Action>
	</Card.Header>
	<Card.Content class="grid grid-cols-[minmax(0,1fr)] gap-4">
		{#if adding}
			<div class="grid grid-cols-[minmax(0,1fr)] gap-5 rounded-lg border p-4 sm:p-5">
				<div class="bg-muted flex w-fit flex-wrap gap-1 rounded-lg p-1" role="group" aria-label="Where the machines come from">
					{#each FROM as from (from.id)}
						<button
							type="button"
							aria-pressed={adding === from.id}
							class="rounded-md px-3 py-1 text-sm font-medium transition-colors {adding === from.id ? 'bg-background shadow-xs' : 'text-muted-foreground hover:text-foreground'}"
							onclick={() => (adding = from.id)}>{from.label}</button
						>
					{/each}
				</div>
				{#if adding === 'one'}
					<form class="grid gap-5" onsubmit={added}>
						<div class="grid gap-4 sm:grid-cols-3">
							<Field label="Name" id="add-name"><Input id="add-name" class="font-mono" placeholder="web-1" bind:value={add.name} required /></Field>
							<Field label="Address" id="add-where" help="As you would SSH to it: user@address, and :port if it is not 22.">
								<Input id="add-where" class="font-mono" placeholder="admin@203.0.113.10" bind:value={add.where} required />
							</Field>
							<GroupField id="add-group" {groups} bind:value={add.group} />
						</div>
						<details class="text-sm">
							<summary class="text-muted-foreground hover:text-foreground w-fit cursor-pointer">More options</summary>
							<div class="grid gap-3 pt-3">
								<Field label="Tags" id="add-tags" help="Labels of your own, with commas between, such as prod, web."><Input id="add-tags" class="w-64 font-mono" bind:value={add.tags} /></Field>
								<label class="flex items-center gap-2"><input type="checkbox" bind:checked={add.canary} />Canary: deploy to this machine first</label>
								<label class="flex items-center gap-2"><input type="checkbox" bind:checked={add.scan} />Save its SSH host key now, so a deploy can tell it is the same machine</label>
							</div>
						</details>
						<div class="flex flex-wrap items-center gap-3">
							<Button type="submit" disabled={config.busy || !!groupWrong(add.group)}>Add machine</Button>
							<span class="text-muted-foreground text-xs">It does not need pfw yet. The first deploy installs it.</span>
						</div>
					</form>
				{:else}
					{#key adding}<Tailnet {fleet} from={adding === 'aws' ? 'aws' : 'tailscale'} {check} />{/key}
				{/if}
			</div>
		{/if}

		<LoginAlert machines={fleet.machines} added={fresh} />
		<OwnerAlert {fleet} />

		<!-- Finding, narrowing, and what is done to the ones ticked. -->
		{#if long || chosen.length}
		<div class="flex flex-wrap items-center gap-2">
			{#if long}
			<Input class="h-8 w-56" placeholder="Search" aria-label="Find a machine" bind:value={search} />
			<div class="flex flex-wrap gap-1">
				{#each FILTERS as filter (filter.label)}
					{#if filter.is === null || count(filter.is)}
						<button
							type="button"
							aria-pressed={only === filter.is}
							class="rounded-full border px-2.5 py-0.5 text-xs transition-colors {only === filter.is ? 'bg-muted border-foreground/40' : 'text-muted-foreground hover:text-foreground'}"
							onclick={() => (only = filter.is)}
						>
							{filter.label} <span class="tabular-nums">{count(filter.is)}</span>
						</button>
					{/if}
				{/each}
			</div>
			{/if}
			{#if long && places.length > 1}
				<select class="{selectField} h-8 text-xs" bind:value={group} aria-label="Group or tag">
					<option value="">All groups and tags</option>
					{#each places as name (name)}<option value={name}>{name}</option>{/each}
				</select>
			{/if}
			{#if chosen.length}
				<form class="bg-muted ml-auto flex flex-wrap items-center gap-1.5 rounded-lg px-2 py-1" onsubmit={(event) => tag(chosen, event)}>
					<span class="px-1 text-xs font-medium">{chosen.length} selected</span>
					<Button size="sm" variant="outline" type="button" onclick={() => run('plan', chosen)}>Plan</Button>
					<Button size="sm" variant="outline" type="button" onclick={() => run('deploy', chosen)}>Deploy…</Button>
					<Input class="h-7 w-24 font-mono text-xs" placeholder="add tag" aria-label="A tag for the ticked machines" bind:value={tagging} />
					<Button size="sm" variant="outline" type="button" disabled={config.busy} onclick={() => remove(chosen)}>Remove</Button>
				</form>
			{/if}
		</div>
		{/if}

		{#if fleet.machines.length === 0}
			{#if !adding}
				<div class="grid justify-items-center gap-3 rounded-lg border border-dashed p-10 text-center">
					<p class="font-medium">No machines yet</p>
					<p class="text-muted-foreground max-w-sm text-sm">Add the Linux machines you want pfw to protect. They do not need pfw installed: the first deploy does that.</p>
					<Button onclick={() => (adding = 'aws')}><PlusIcon />Add machines</Button>
				</div>
			{/if}
		{:else}
			<div class="max-h-[40rem] overflow-auto rounded-lg border">
				<table class="w-full text-sm">
					<thead class="bg-card text-muted-foreground sticky top-0 z-10 text-left text-xs">
						<tr class="border-b">
							<th class="w-10 py-2 pl-3"><input type="checkbox" checked={allShown} onchange={tickAll} aria-label="Tick every machine shown" /></th>
							<th class="py-2 font-medium">Machine</th>
							<th class="hidden py-2 font-medium sm:table-cell">Group</th>
							<th class="hidden py-2 font-medium sm:table-cell">Policy</th>
							<th class="hidden py-2 font-medium sm:table-cell">Mode</th>
							<th class="py-2 font-medium">Status</th>
							<th class="w-8"></th>
						</tr>
					</thead>
					<tbody>
						{#each shown as row (row.machine.name)}
							{@const machine = row.machine}
							{@const opened = open === machine.name}
							{@const seen = live.seen[machine.name]?.status}
							{@const says = wanted(fleet, machine)}
							<tr class="hover:bg-muted/40 cursor-pointer border-b last:border-0 {opened ? 'bg-muted/40' : ''}" onclick={() => (open = opened ? null : machine.name)}>
								<td class="py-2.5 pl-3" onclick={(event) => event.stopPropagation()}>
									<input type="checkbox" bind:checked={ticked[machine.name]} aria-label="Tick {machine.name}" />
								</td>
								<td class="py-2.5 pr-4">
									<span class="font-medium">{machine.name}</span>
									{#each machine.tags as name (name)}<span class="bg-muted text-muted-foreground ml-1.5 rounded px-1.5 py-0.5 text-xs">{name}</span>{/each}
									<span class="text-muted-foreground block font-mono text-xs">{machine.where}</span>
								</td>
								<td class="hidden py-2.5 pr-4 sm:table-cell">{machine.group}</td>
								<td class="hidden max-w-56 py-2.5 pr-4 sm:table-cell">
									{#if hasPolicy(says)}
										<span class="block truncate font-mono text-xs" title={says.default}>{says.default || 'by route only'}</span>
									{:else}
										<Button size="xs" variant="outline" onclick={(event: MouseEvent) => (event.stopPropagation(), config.openGroup(machine.group))}>Choose a policy</Button>
									{/if}
								</td>
								<td class="hidden py-2.5 pr-4 whitespace-nowrap sm:table-cell">
									{#if seen}{seen.shadow ? 'Shadow mode' : 'Enforcing'}{:else}<span class="text-muted-foreground">–</span>{/if}
								</td>
								<td class="py-2.5 pr-3 sm:whitespace-nowrap"><span class="mr-2 inline-block size-2 rounded-full {row.tone}"></span>{row.label}</td>
								<td class="pr-2"><ChevronIcon class="text-muted-foreground size-4 transition-transform {opened ? 'rotate-90' : ''}" /></td>
							</tr>
							{#if opened}
								<tr class="bg-muted/40 border-b last:border-0">
									<td></td>
									<td colspan={6} class="py-3 pr-3">
										<div class="grid max-w-3xl gap-4 whitespace-normal">
											{#if crowded && otherFleet(fleet, machine)}
												<OwnerAlert fleet={{ ...fleet, machines: [machine] }} />
											{/if}
											{#if row.is === 'differs'}
												<div class="grid gap-2">
													<p>This machine does not run what its settings say. Either it was changed by hand, or the settings changed and are not deployed yet.</p>
													<div class="bg-background divide-y rounded-lg border">
														{#each row.differs as each (each.what)}
															<div class="grid items-center gap-x-4 gap-y-1 px-3 py-2 sm:grid-cols-[1.2fr_1fr_1fr_auto]">
																<span class="font-medium">{each.what}</span>
																<span><span class="text-muted-foreground block text-xs">Running now</span><span class="font-mono text-xs">{each.live}</span></span>
																<span><span class="text-muted-foreground block text-xs">In the settings</span><span class="font-mono text-xs">{each.wanted}</span></span>
																<Button size="sm" variant="outline" disabled={config.busy} onclick={() => keep(machine, [each])}>Keep what runs</Button>
															</div>
														{/each}
													</div>
													<p class="text-muted-foreground text-xs">
														Deploy to make the machine match the settings. Or keep what is running, which changes the settings for every machine in {machine.group}.
													</p>
												</div>
											{:else if row.is !== 'ok' && row.about}
												<p>{row.about}</p>
											{/if}

											<dl class="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[8rem_1fr]">
												{#if seen}
													<dt class="text-muted-foreground">Policy</dt>
													<dd class="font-mono text-xs leading-5">{seen.policies.map((policy) => policy.name.replace(/^ops:policies\//, '')).join(', ') || 'none'}</dd>
													<dt class="text-muted-foreground">Interfaces</dt>
													<dd class="font-mono text-xs leading-5">{seen.interfaces.map((each) => each.name).join(', ') || 'none'}</dd>
													{@const owner = seen.fleet}
													<dt class="text-muted-foreground">Last deploy</dt>
													<dd>
														{#if owner === undefined}
															unknown: its pfw is too old to say
														{:else if !owner}
															never
														{:else}
															{owner.at ? owner.at.replace('T', ' ').replace('Z', ' UTC') : 'at an unknown time'}{owner.by ? ` by ${owner.by}` : ''}{#if owner.id !== fleet.id}, from <span class="text-destructive font-medium">{owner.name || owner.id}</span>{/if}
														{/if}
													</dd>
												{/if}
												{#if machine.own.interfaces || machine.own.fit === 'true'}
													<dt class="text-muted-foreground">Its own settings</dt>
													<dd>
														{#if machine.own.interfaces}interface <span class="font-mono text-xs">{machine.own.interfaces}</span>{/if}{#if machine.own.fit === 'true'}{machine.own.interfaces ? ', ' : ''}network card changes allowed{/if}
													</dd>
												{/if}
												{#if fleet.control === machine.name}
													<dt class="text-muted-foreground">Control page</dt>
													<dd>served by this machine</dd>
												{/if}
												<dt class="text-muted-foreground">Tags</dt>
												<dd>
													<form class="flex flex-wrap items-center gap-1" onsubmit={(event) => tag([machine.name], event)}>
														{#each machine.tags as name (name)}
															<span class="bg-background flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs">
																{name}
																<button type="button" class="hover:text-destructive" aria-label="Take {name} off {machine.name}" disabled={config.busy} onclick={() => untag(machine, name)}><XIcon class="size-3" /></button>
															</span>
														{/each}
														<Input class="h-6 w-24 text-xs" placeholder="add tag" aria-label="A tag for {machine.name}" bind:value={tagging} />
													</form>
												</dd>
											</dl>

											<div class="flex flex-wrap gap-2">
												<Button size="sm" variant={row.is === 'ok' ? 'outline' : 'default'} onclick={() => run('deploy', [machine.name])}>Deploy to this machine</Button>
												<Button size="sm" variant="outline" onclick={() => run('plan', [machine.name])}>Plan</Button>
												{#if row.is === 'differs' && row.differs.length > 1}<Button size="sm" variant="outline" disabled={config.busy} onclick={() => keep(machine, row.differs)}>Keep everything that runs</Button>{/if}
												<Button class="ml-auto" size="sm" variant="outline" disabled={config.busy} onclick={() => remove([machine.name])}>Remove from fleet</Button>
											</div>
										</div>
									</td>
								</tr>
							{/if}
						{:else}
							<tr><td colspan={7} class="text-muted-foreground p-6 text-center text-sm">No machine matches.</td></tr>
						{/each}
					</tbody>
				</table>
			</div>
			{#if shown.length < rows.length}
				<p class="text-muted-foreground text-xs">{shown.length} of {rows.length} shown.</p>
			{/if}
		{/if}
	</Card.Content>
</Card.Root>
