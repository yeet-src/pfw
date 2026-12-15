<script lang="ts">
	// The machines of the fleet, made to be used with many of them: found by
	// name, narrowed to the ones that want looking at, which are first, and
	// changed several at a time. A row is one line; what there is to say of a
	// machine, and to do to it, opens under it.
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import ChevronIcon from '@lucide/svelte/icons/chevron-right';
	import XIcon from '@lucide/svelte/icons/x';
	import Tailnet from '#lib/components/webconfig/Tailnet.svelte';
	import { config, selectField, type Fleet, type Machine, type Probe } from '#lib/webconfig/config.svelte.js';
	import { confirm } from '#lib/confirm.svelte.js';
	import { differences, wanted, type Difference } from '#lib/webconfig/drift.js';
	import { live } from '#lib/webconfig/live.svelte.js';

	let { fleet }: { fleet: Fleet } = $props();

	const groups = $derived(fleet.groups.filter((group) => group.kind === 'group').map((group) => group.name));

	// Each machine as it runs now, against what its files say.
	const names = $derived(fleet.machines.map((machine) => machine.name).join('\n'));
	$effect(() => live.watch(names.split('\n').filter(Boolean)));

	// Why a machine's firewall does not answer, and what would mend it.
	function unready(probe: Probe | undefined): { label: string; about: string; mended: boolean } {
		const keyed = fleet.key ? 'The next deploy does it, with the yeet key this page holds.' : 'Give this page a yeet key, under Commit and deploy, and the next deploy does it.';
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
				return { label: 'asking…', about: 'Its firewall does not answer. Asking the machine why.', mended: true };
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
			const owner = seen?.status?.fleet;
			if (owner && fleet.id && owner.id !== fleet.id) {
				return {
					machine,
					is: 'attention',
					label: `belongs to ${owner.name || 'another fleet'}`,
					about: `Another fleet deploys to it: ${owner.name || owner.id}${owner.origin ? ` (${owner.origin})` : ''}, last ${owner.at}${owner.by ? ` by ${owner.by}` : ''}. A deploy from here stops at it. To take it over, tick Take over under Commit and deploy.`,
					tone: 'bg-destructive/15',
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
					tone: 'bg-destructive/15',
					differs: []
				};
			}
			if (seen?.status) {
				const differs = differences(wanted(fleet, machine), seen.status);
				return differs.length
					? { machine, is: 'differs', label: `${differs.length} ${differs.length === 1 ? 'difference' : 'differences'}`, about: 'It does not run what its files say.', tone: 'bg-caution/25', differs }
					: { machine, is: 'ok', label: 'as configured', about: 'It runs what its files say.', tone: 'bg-good/15', differs };
			}
			if (!seen) return { machine, is: 'asking', label: 'asking…', about: '', tone: 'bg-muted', differs: [] };
			const why = unready(live.probed[machine.name]);
			return { machine, is: 'attention', label: why.label, about: why.about, tone: why.mended ? 'bg-caution/25' : 'bg-destructive/15', differs: [] };
		})
	);
	const ORDER: Is[] = ['attention', 'differs', 'asking', 'ok'];
	const FILTERS: { is: Is | null; label: string }[] = [
		{ is: null, label: 'All' },
		{ is: 'attention', label: 'Not ready' },
		{ is: 'differs', label: 'Differs' },
		{ is: 'ok', label: 'As configured' }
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
	let add = $state({ name: '', where: '', group: '', tags: '', canary: false, scan: true });
	async function added(event: SubmitEvent) {
		event.preventDefault();
		const ok = await config.act((answer) => answer.said?.replace(/^✔\s*/, '') || `${add.name} is in the fleet`, '/api/hosts/add', {
			...add,
			group: add.group || groups[0],
			tags: add.tags.split(',').map((each) => each.trim()).filter(Boolean)
		});
		if (ok) add = { name: '', where: '', group: add.group, tags: '', canary: false, scan: true };
	}
</script>

<Card.Root class="min-w-0">
	<Card.Header>
		<Card.Title>Machines</Card.Title>
		<Card.Description>
			{fleet.machines.length}
			{fleet.machines.length === 1 ? 'machine' : 'machines'}. A machine's group says what it runs; a tag marks it, for a deploy limited to the tag or for settings of the tag's own.
		</Card.Description>
		<Card.Action class="flex gap-2">
			<Button size="sm" variant={adding === 'tailnet' ? 'secondary' : 'outline'} onclick={() => (adding = adding === 'tailnet' ? null : 'tailnet')}>From Tailscale</Button>
			<Button size="sm" variant={adding === 'aws' ? 'secondary' : 'outline'} onclick={() => (adding = adding === 'aws' ? null : 'aws')}>From AWS</Button>
			<Button size="sm" variant={adding === 'one' ? 'secondary' : 'default'} onclick={() => (adding = adding === 'one' ? null : 'one')}>Add a machine</Button>
		</Card.Action>
	</Card.Header>
	<Card.Content class="grid gap-3">
		{#if adding === 'one'}
			<form class="bg-muted/40 grid gap-2 rounded-lg border p-3" onsubmit={added}>
				<div class="flex flex-wrap items-center gap-2">
					<Input class="w-40 font-mono" placeholder="name" bind:value={add.name} required />
					<Input class="w-64 font-mono" placeholder="[user@]address[:port]" bind:value={add.where} required />
					<select class={selectField} value={add.group || groups[0]} onchange={(event) => (add.group = event.currentTarget.value)} aria-label="Group">
						{#each groups as name (name)}<option value={name}>{name}</option>{/each}
					</select>
					<Input class="w-44 font-mono" placeholder="tags, with commas" bind:value={add.tags} />
					<label class="flex items-center gap-1.5 text-sm" title="One of the machines a deploy reaches first"><input type="checkbox" bind:checked={add.canary} />canary</label>
					<label class="flex items-center gap-1.5 text-sm" title="Its SSH host key is fetched into known_hosts, which a deploy holds it to">
						<input type="checkbox" bind:checked={add.scan} />fetch host key
					</label>
					<Button type="submit" disabled={config.busy}>Add</Button>
				</div>
				<p class="text-muted-foreground text-xs">It needs no pfw yet: a deploy installs it, with a yeet key. Check the host key fetched is the one you expect.</p>
			</form>
		{:else if adding === 'tailnet'}
			<Tailnet {fleet} />
		{:else if adding === 'aws'}
			<Tailnet {fleet} from="aws" />
		{/if}

		<!-- Finding, narrowing, and what is done to the ones ticked. -->
		<div class="flex flex-wrap items-center gap-2">
			<Input class="h-8 w-56" placeholder="find by name, address, tag…" aria-label="Find a machine" bind:value={search} />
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
			{#if places.length > 1}
				<select class="{selectField} h-8 text-xs" bind:value={group} aria-label="Group or tag">
					<option value="">every group and tag</option>
					{#each places as name (name)}<option value={name}>{name}</option>{/each}
				</select>
			{/if}
			{#if chosen.length}
				<form class="bg-muted ml-auto flex flex-wrap items-center gap-1.5 rounded-lg px-2 py-1" onsubmit={(event) => tag(chosen, event)}>
					<span class="px-1 text-xs font-medium">{chosen.length} ticked</span>
					<Button size="sm" variant="ghost" type="button" onclick={() => run('plan', chosen)}>Plan</Button>
					<Button size="sm" variant="ghost" type="button" onclick={() => run('deploy', chosen)}>Deploy…</Button>
					<Input class="h-7 w-24 font-mono text-xs" placeholder="tag them" aria-label="A tag for the ticked machines" bind:value={tagging} />
					<Button size="sm" variant="ghost" type="button" disabled={config.busy} onclick={() => remove(chosen)}>Remove</Button>
				</form>
			{/if}
		</div>

		{#if fleet.machines.length === 0}
			<p class="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">No machines yet. Add one, or take them from Tailscale.</p>
		{:else}
			<div class="max-h-[40rem] overflow-auto rounded-lg border">
				<table class="w-full text-sm">
					<thead class="bg-card text-muted-foreground sticky top-0 z-10 text-left text-xs">
						<tr class="border-b">
							<th class="w-8 py-2 pl-3"><input type="checkbox" checked={allShown} onchange={tickAll} aria-label="Tick every machine shown" /></th>
							<th class="py-2 font-medium">Machine</th>
							<th class="py-2 font-medium">Group</th>
							<th class="py-2 font-medium">Tags</th>
							<th class="py-2 font-medium">Now</th>
							<th class="w-8"></th>
						</tr>
					</thead>
					<tbody>
						{#each shown as row (row.machine.name)}
							{@const machine = row.machine}
							{@const opened = open === machine.name}
							<tr class="hover:bg-muted/40 cursor-pointer border-b last:border-0 {opened ? 'bg-muted/40' : ''}" onclick={() => (open = opened ? null : machine.name)}>
								<td class="py-1.5 pl-3" onclick={(event) => event.stopPropagation()}>
									<input type="checkbox" bind:checked={ticked[machine.name]} aria-label="Tick {machine.name}" />
								</td>
								<td class="py-1.5 pr-3 font-mono font-medium whitespace-nowrap">
									{machine.name}
									{#if fleet.control === machine.name}<span class="text-muted-foreground ml-1 font-sans text-xs font-normal" title="It serves the fleet's control page">serves page</span>{/if}
								</td>
								<td class="py-1.5 pr-3 font-mono text-xs">{machine.group}</td>
								<td class="py-1.5 pr-3">
									{#each machine.tags as name (name)}<span class="bg-muted mr-1 rounded px-1.5 py-0.5 font-mono text-xs">{name}</span>{/each}
								</td>
								<td class="py-1.5 pr-3 whitespace-nowrap"><Badge class="{row.tone} text-foreground">{row.label}</Badge></td>
								<td class="pr-2"><ChevronIcon class="text-muted-foreground size-4 transition-transform {opened ? 'rotate-90' : ''}" /></td>
							</tr>
							{#if opened}
								<tr class="bg-muted/40 border-b last:border-0">
									<td></td>
									<td colspan={5} class="py-3 pr-3">
										<div class="grid gap-3">
											<div class="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
												<span class="text-muted-foreground">SSH <span class="text-foreground font-mono">{machine.where}</span></span>
												{#if live.seen[machine.name]?.status}
													{@const owner = live.seen[machine.name]?.status?.fleet}
													<span class="text-muted-foreground">
														claimed by
														{#if owner === undefined}
															<span title="Its pfw is older than the one that marks a machine with its fleet.">unknown: its pfw does not say</span>
														{:else if !owner}
															<span class="text-foreground">no fleet</span>: the next deploy claims it
														{:else if owner.id === fleet.id}
															<span class="text-foreground">this fleet</span>, deployed <span class="font-mono">{owner.commit || '?'}</span>{owner.by ? ` by ${owner.by}` : ''}{owner.at ? `, ${owner.at.replace('T', ' ').replace('Z', ' UTC')}` : ''}
														{:else}
															<span class="text-destructive font-medium">{owner.name || owner.id}</span>{owner.origin ? ` (${owner.origin})` : ''}, deployed
															<span class="font-mono">{owner.commit || '?'}</span>{owner.by ? ` by ${owner.by}` : ''}{owner.at ? `, ${owner.at.replace('T', ' ').replace('Z', ' UTC')}` : ''}
														{/if}
													</span>
												{/if}
												{#if machine.own.interfaces || machine.own.fit === 'true'}
													<span class="text-muted-foreground">
														its own:
														{#if machine.own.interfaces}<span class="text-foreground font-mono">{machine.own.interfaces}</span>{/if}{#if machine.own.fit === 'true'}{machine.own.interfaces ? ', ' : ''}MTU and queues changed for pfw{/if}
													</span>
												{/if}
												<form class="flex flex-wrap items-center gap-1" onsubmit={(event) => tag([machine.name], event)}>
													<span class="text-muted-foreground">tags</span>
													{#each machine.tags as name (name)}
														<span class="bg-background flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono">
															{name}
															<button type="button" class="hover:text-destructive" aria-label="Take {name} off {machine.name}" disabled={config.busy} onclick={() => untag(machine, name)}><XIcon class="size-3" /></button>
														</span>
													{/each}
													<Input class="h-6 w-20 font-mono text-xs" placeholder="+ tag" aria-label="A tag for {machine.name}" bind:value={tagging} />
												</form>
											</div>

											{#if row.is === 'differs'}
												<div class="grid gap-1.5">
													<p class="text-sm">It does not run what <span class="font-mono">inventory/group_vars/{machine.group}.yml</span> says: changed on the machine or from the control page, or the files changed and are not deployed.</p>
													{#each row.differs as each (each.what)}
														<div class="bg-background flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border px-3 py-1.5 text-sm">
															<span class="w-56 font-medium">{each.what}</span>
															<span class="text-muted-foreground">files say <span class="text-foreground font-mono">{each.wanted}</span></span>
															<span class="text-muted-foreground">it runs <span class="text-foreground font-mono">{each.live}</span></span>
															<Button class="ml-auto" size="sm" variant="outline" disabled={config.busy} onclick={() => keep(machine, [each])}>Keep what runs</Button>
														</div>
													{/each}
													<p class="text-muted-foreground text-xs">Keeping writes to the group's file, for every machine in {machine.group}. A deploy puts back what the files say.</p>
												</div>
											{:else if row.about}
												<p class="text-sm">{row.about}</p>
											{/if}

											<div class="flex flex-wrap gap-2">
												{#if row.is === 'differs' && row.differs.length > 1}<Button size="sm" disabled={config.busy} onclick={() => keep(machine, row.differs)}>Keep all {row.differs.length}</Button>{/if}
												<Button size="sm" variant="outline" onclick={() => run('plan', [machine.name])}>Plan for it</Button>
												<Button size="sm" variant="outline" onclick={() => run('deploy', [machine.name])}>Deploy to it…</Button>
												<Button class="ml-auto" size="sm" variant="ghost" disabled={config.busy} onclick={() => remove([machine.name])}>Remove</Button>
											</div>
										</div>
									</td>
								</tr>
							{/if}
						{:else}
							<tr><td colspan={6} class="text-muted-foreground p-6 text-center text-sm">No machine matches.</td></tr>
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
