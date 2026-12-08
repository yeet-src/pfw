<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/circle-check';
	import AlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { Badge } from '#lib/components/ui/badge/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import TrialSelect from '#lib/components/TrialSelect.svelte';
	import { Refused, type CompileError, type Knob } from '#lib/ctl.js';
	import { fleet } from '#lib/fleet.svelte.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import Source from '#lib/components/Source.svelte';
	import { catalog, type Listed } from '#lib/catalog.svelte.js';
	import type { Firewall } from '#lib/firewall.svelte.js';

	/* Every policy in git: the fleet's own repository and the remotes it
	 * pins, as the machine that serves the page pulled them at its last
	 * deploy. Beside each, the firewalls it is in place on now. A row opens
	 * the policy: its source, and beside it what it is for.
	 */
	let { firewalls }: { firewalls: Firewall[] } = $props();

	$effect(() => {
		catalog.load();
	});

	// REMOTE:PATH@COMMIT in three parts.
	const parts = (name: string) => {
		const at = name.lastIndexOf('@');
		const [source, commit] = at < 0 ? [name, ''] : [name.slice(0, at), name.slice(at + 1)];
		const colon = source.indexOf(':');
		return { key: source, remote: colon < 0 ? '' : source.slice(0, colon), path: colon < 0 ? source : source.slice(colon + 1), commit };
	};
	const keyOf = (name: string) => parts(name).key;

	// Where each policy is in place: its key -> the firewalls, and at which commit.
	const placed = $derived.by(() => {
		const byKey = new Map<string, { firewall: string; commit: string; shadow: boolean }[]>();
		for (const firewall of firewalls) {
			for (const key of new Set((firewall.status?.policies ?? []).map((policy) => policy.name))) {
				const { key: source, commit } = parts(key);
				byKey.set(source, [...(byKey.get(source) ?? []), { firewall: firewall.name, commit, shadow: firewall.status?.shadow ?? false }]);
			}
		}
		return byKey;
	});

	// In place first, then by remote and path.
	const rows = $derived(
		[...catalog.entries].sort((a, b) => Number(placed.has(keyOf(b.name))) - Number(placed.has(keyOf(a.name))) || a.name.localeCompare(b.name))
	);
	const remotes = $derived([...new Set(catalog.entries.map((entry) => parts(entry.name).remote).filter(Boolean))]);

	// The policy being read, and the sources read so far.
	let reading = $state<Listed | null>(null);
	let sources = $state<Record<string, string>>({});
	async function read(entry: Listed) {
		reading = entry;
		configuring = false;
		verdict = null;
		if (sources[entry.name] === undefined) {
			sources[entry.name] = await catalog.source(entry).catch((error) => `// ${error?.message ?? error}`);
		}
	}

	/* Configuring one to apply: the firewalls it goes to, what its knobs
	 * are set to there, where it is put and for how long it is on trial.
	 * A knob left empty keeps what the firewall holds for it.
	 */
	const answering = $derived(firewalls.filter((firewall) => firewall.status?.running));
	let configuring = $state(false);
	let onto = $state<Record<string, boolean>>({});
	let held = $state<Knob[]>([]);
	let values = $state<Record<string, string>>({});
	let place = $state<'default' | 'first' | 'route'>('default');
	let route = $state('');
	let span = $state('10m');
	let working = $state(false);
	let verdict = $state<{ ok: boolean; text: string; errors: CompileError[] } | null>(null);

	const targets = $derived(answering.filter((firewall) => onto[firewall.name]));
	const policy = $derived(reading && sources[reading.name] !== undefined ? { name: reading.name, source: sources[reading.name] } : null);
	const ready = $derived(policy !== null && targets.length > 0 && (place !== 'route' || route.trim() !== ''));
	// What applying as the default takes the place of, by firewall.
	const replaced = $derived(place === 'default' ? targets.flatMap((firewall) => (firewall.status?.policy ? [`${firewall.name}: ${parts(firewall.status.policy.name).path}`] : [])) : []);

	const refused = (error: unknown) =>
		(verdict = { ok: false, text: error instanceof Error ? error.message : String(error), errors: error instanceof Refused ? error.errors : [] });

	async function configure() {
		configuring = true;
		verdict = null;
		values = {};
		held = [];
		onto = Object.fromEntries(answering.map((firewall) => [firewall.name, true]));
		// What the first firewall holds for its knobs: the defaults, and any already set.
		const [first] = answering;
		if (!first || !policy) return;
		try {
			held = (await first.ctl.knobsOf(policy)).knobs;
			values = Object.fromEntries(held.filter((knob) => knob.set).map((knob) => [knob.name, String(knob.value)]));
		} catch (error) {
			refused(error);
		}
	}

	async function check() {
		if (!policy) return;
		working = true;
		try {
			const checked = await Promise.all(targets.map(async (firewall) => ({ firewall, entry: (await firewall.ctl.check(policy)).entries[0] })));
			const failed = checked.find(({ entry }) => !entry.ok);
			const rules = checked[0].entry.rules.filter((rule) => rule !== '-');
			verdict = failed
				? { ok: false, text: `It does not compile on ${failed.firewall.name}`, errors: failed.entry.errors }
				: { ok: true, text: `It compiles. ${rules.length ? `Rules: ${rules.join(', ')}` : 'It names no rule.'}`, errors: [] };
		} catch (error) {
			refused(error);
		} finally {
			working = false;
		}
	}

	async function apply() {
		if (!policy) return;
		working = true;
		const at = place === 'route' ? route.trim() : place === 'first' ? 'first' : null;
		const set = Object.entries(values).filter(([, value]) => value.trim() !== '');
		try {
			await fleet.run(targets, `Applied ${parts(policy.name).path}${span ? `, on trial for ${span}` : ''}`, async (ctl) => {
				for (const [knob, value] of set) await ctl.knobSetFor(policy, knob, value.trim());
				return ctl.apply(policy, { at, confirm: span || null });
			});
			reading = null;
		} catch (error) {
			refused(error);
		} finally {
			working = false;
		}
	}

	const field = 'border-input bg-background focus-visible:ring-ring/50 select-field h-9 w-full rounded-md border pl-2.5 text-sm shadow-xs outline-none focus-visible:ring-3 dark:bg-input/30';

	const SEVERITY: Record<string, string> = { critical: 'bg-drop/15', high: 'bg-rst/15', medium: 'bg-(--shadow)/15', low: 'bg-muted' };
</script>

<Card.Root class="min-w-0">
	<Card.Header>
		<Card.Title>Policies in git</Card.Title>
		<Card.Description>
			Every policy the fleet's repository and its pinned remotes hold, as of the last deploy, and where each is in place now. Choose one to read it.
		</Card.Description>
	</Card.Header>
	<Card.Content>
		{#if rows.length === 0}
			<p class="text-muted-foreground rounded-lg border border-dashed p-6 text-center text-sm">
				None are listed here yet: a deploy writes them beside the page, on the machine that serves it.
			</p>
		{:else}
			<p class="text-muted-foreground mb-3 text-xs">
				{rows.length} policies from {remotes.length === 1 ? '1 remote' : `${remotes.length} remotes`}; {placed.size} in place.
			</p>
			<div class="max-h-[32rem] overflow-auto">
				<Table.Root>
					<Table.Header>
						<Table.Row>
							<Table.Head>Policy</Table.Head>
							<Table.Head>What it does</Table.Head>
							<Table.Head>Tags</Table.Head>
							<Table.Head>In place on</Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each rows as entry (entry.name)}
							{@const name = parts(entry.name)}
							{@const at = placed.get(name.key) ?? []}
							<Table.Row class="cursor-pointer" onclick={() => read(entry)}>
								<Table.Cell class="align-top font-mono text-xs">
									<button type="button" class="text-left font-medium hover:underline" onclick={(event) => { event.stopPropagation(); read(entry); }}>
										{#if name.remote}<span class="text-muted-foreground font-normal">{name.remote}:</span>{/if}{name.path}
									</button>
									{#if name.commit}<span class="text-muted-foreground block">@ {name.commit}</span>{/if}
								</Table.Cell>
								<Table.Cell class="max-w-md align-top text-sm whitespace-normal">
									{entry.meta.description ?? ''}
									{#if entry.meta.severity}<Badge class="text-foreground ml-1 {SEVERITY[entry.meta.severity] ?? 'bg-muted'}">{entry.meta.severity}</Badge>{/if}
									{#each entry.meta.cves ?? [] as cve (cve)}<Badge variant="outline" class="ml-1 font-mono">{cve}</Badge>{/each}
								</Table.Cell>
								<Table.Cell class="align-top">
									<span class="flex flex-wrap gap-1">
										{#each entry.meta.tags ?? [] as tag (tag)}<Badge variant="secondary">{tag}</Badge>{/each}
									</span>
								</Table.Cell>
								<Table.Cell class="align-top">
									{#if at.length}
										<span class="flex flex-wrap gap-1">
											{#each at as each (each.firewall)}
												<Badge class="bg-pass/15 text-foreground font-mono" title={each.commit && each.commit !== name.commit ? `at ${each.commit}, not ${name.commit}` : undefined}>
													{each.firewall}{#if each.shadow}<span class="text-muted-foreground font-sans"> · shadow</span>{/if}{#if each.commit && name.commit && each.commit !== name.commit}<span class="text-muted-foreground"> @ {each.commit}</span>{/if}
												</Badge>
											{/each}
										</span>
									{:else}
										<span class="text-muted-foreground text-xs">nowhere</span>
									{/if}
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
		{/if}
	</Card.Content>
</Card.Root>

<Dialog.Root open={reading !== null} onOpenChange={(open) => { if (!open) reading = null; }}>
	<Dialog.Content class="flex max-h-[92dvh] flex-col gap-4 p-4 sm:max-w-[min(72rem,calc(100%_-_2rem))] sm:p-6">
		{#if reading}
			{@const name = parts(reading.name)}
			{@const meta = reading.meta}
			{@const at = placed.get(name.key) ?? []}
			{@const knobs = Object.entries(meta.knobs ?? {})}
			<Dialog.Header class="pr-8">
				<Dialog.Title class="font-mono text-sm break-all">
					{#if name.remote}<span class="text-muted-foreground font-normal">{name.remote}:</span>{/if}{name.path}
					{#if name.commit}<span class="text-muted-foreground font-normal"> @ {name.commit}</span>{/if}
				</Dialog.Title>
				<Dialog.Description>{meta.description ?? 'It does not say what it is for.'}</Dialog.Description>
			</Dialog.Header>
			<!-- Narrow, one column that scrolls as a whole; wide, the source and the side scroll apart. -->
			<div class="grid min-h-0 flex-1 gap-4 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_20rem] lg:overflow-hidden">
				<Source source={sources[reading.name] ?? '// Reading it…'} class="bg-muted/40 h-[38dvh] shrink-0 overflow-auto rounded-lg border p-3 sm:p-4 lg:h-auto lg:min-h-0" />
				<aside class="grid content-start gap-4 text-sm lg:min-h-0 lg:overflow-y-auto lg:pr-1">
					{#if configuring}
						<section class="grid gap-2">
							<h3 class="text-muted-foreground text-xs font-medium tracking-wide uppercase">Apply it on</h3>
							{#each answering as firewall (firewall.name)}
								<label class="flex items-center gap-2">
									<input type="checkbox" bind:checked={onto[firewall.name]} class="accent-foreground size-4" />
									<span class="font-mono text-xs">{firewall.name}</span>
									{#if firewall.status?.shadow}<span class="text-muted-foreground text-xs">shadow</span>{/if}
								</label>
							{:else}
								<p class="text-muted-foreground">No firewall answers.</p>
							{/each}
						</section>
						{#if knobs.length}
							<section class="grid gap-3">
								<h3 class="text-muted-foreground text-xs font-medium tracking-wide uppercase">Knobs</h3>
								{#each knobs as [knob, about] (knob)}
									{@const holds = held.find((each) => each.name === knob)}
									<div class="grid gap-1.5">
										<Label for="knob-{knob}" class="font-mono text-xs">{knob}</Label>
										<Input id="knob-{knob}" bind:value={values[knob]} class="font-mono" placeholder={holds ? `${holds.default} (its default)` : 'its default'} />
										<p class="text-muted-foreground text-xs">{about}</p>
									</div>
								{/each}
							</section>
						{/if}
						<section class="grid gap-2">
							<Label for="catalog-place">Where</Label>
							<select id="catalog-place" bind:value={place} class={field}>
								<option value="default">The default: every packet no route claims</option>
								<option value="first">Run first: added to the end of the chain</option>
								<option value="route">A route: the packets it names</option>
							</select>
							{#if place === 'route'}
								<Input bind:value={route} class="font-mono" placeholder="tcp/22,10.1.0.0/16,if=eth0" aria-label="The route" />
							{/if}
							{#if replaced.length}
								<p class="text-muted-foreground text-xs">It takes the place of the default there now ({replaced.join('; ')}).</p>
							{/if}
						</section>
						<section class="grid gap-2">
							<Label for="catalog-trial">When</Label>
							<TrialSelect id="catalog-trial" bind:value={span} />
						</section>
						{#if verdict}
							<div class="rounded-lg border p-3 {verdict.ok ? 'border-good/40 bg-good/10' : 'border-destructive/40 bg-destructive/10'}" role="status">
								<p class="flex items-center gap-2 font-medium">
									{#if verdict.ok}<CheckIcon class="size-4 shrink-0" />{:else}<AlertIcon class="size-4 shrink-0" />{/if}{verdict.text}
								</p>
								{#if verdict.errors.length}
									<ul class="mt-2 grid gap-1 font-mono text-xs">
										{#each verdict.errors as error, i (i)}
											<li class="flex gap-2">{#if error.line}<span class="text-muted-foreground shrink-0">line {error.line}</span>{/if}<span>{error.text}</span></li>
										{/each}
									</ul>
								{/if}
							</div>
						{/if}
					{:else}
						{#if meta.severity || meta.cves?.length}
							<section class="grid gap-2">
								<h3 class="text-muted-foreground text-xs font-medium tracking-wide uppercase">Vulnerability</h3>
								{#if meta.severity}
									<p><Badge class="text-foreground {SEVERITY[meta.severity] ?? 'bg-muted'}">{meta.severity}</Badge></p>
								{/if}
								{#each meta.cves ?? [] as cve (cve)}
									<div class="rounded-lg border p-3">
										<p class="font-mono text-xs font-medium">{cve}</p>
										<p class="mt-1.5 flex gap-3 text-xs">
											<a class="underline underline-offset-2" href="https://www.cve.org/CVERecord?id={cve}" target="_blank" rel="noreferrer">cve.org</a>
											<a class="underline underline-offset-2" href="https://nvd.nist.gov/vuln/detail/{cve}" target="_blank" rel="noreferrer">NVD</a>
										</p>
									</div>
								{/each}
								{#if meta.patches}
									<p><span class="text-muted-foreground">Stands in for patching</span><br />{meta.patches}</p>
								{/if}
							</section>
						{/if}
						<section class="grid gap-2">
							<h3 class="text-muted-foreground text-xs font-medium tracking-wide uppercase">In place on</h3>
							{#if at.length}
								<span class="flex flex-wrap gap-1">
									{#each at as each (each.firewall)}
										<Badge class="bg-pass/15 text-foreground font-mono">{each.firewall}{#if each.shadow}<span class="text-muted-foreground font-sans"> · shadow</span>{/if}{#if each.commit && name.commit && each.commit !== name.commit}<span class="text-muted-foreground"> @ {each.commit}</span>{/if}</Badge>
									{/each}
								</span>
							{:else}
								<p class="text-muted-foreground">No firewall.</p>
							{/if}
						</section>
						{#if knobs.length}
							<section class="grid gap-2">
								<h3 class="text-muted-foreground text-xs font-medium tracking-wide uppercase">Knobs</h3>
								<dl class="grid gap-1.5">
									{#each knobs as [knob, about] (knob)}
										<div><dt class="font-mono text-xs font-medium">{knob}</dt><dd class="text-muted-foreground">{about}</dd></div>
									{/each}
								</dl>
							</section>
						{/if}
						{#if meta.tags?.length}
							<section class="grid gap-2">
								<h3 class="text-muted-foreground text-xs font-medium tracking-wide uppercase">Tags</h3>
								<span class="flex flex-wrap gap-1">{#each meta.tags as tag (tag)}<Badge variant="secondary">{tag}</Badge>{/each}</span>
							</section>
						{/if}
					{/if}
				</aside>
			</div>
			<Dialog.Footer>
				{#if configuring}
					<Button variant="ghost" class="sm:mr-auto" disabled={working} onclick={() => (configuring = false)}>Back</Button>
					<Button variant="outline" disabled={!ready || working} onclick={check}>Check it</Button>
					<Button disabled={!ready || working || fleet.busy} onclick={apply}>Apply{targets.length > 1 ? ` on ${targets.length} firewalls` : targets.length === 1 ? ` on ${targets[0].name}` : ''}</Button>
				{:else}
					{#if !fleet.immutable}<Button disabled={policy === null || answering.length === 0} onclick={configure}>Configure and apply…</Button>{/if}
				{/if}
			</Dialog.Footer>
		{/if}
	</Dialog.Content>
</Dialog.Root>
