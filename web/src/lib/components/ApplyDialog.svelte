<script lang="ts">
	import CheckIcon from '@lucide/svelte/icons/circle-check';
	import AlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { Textarea } from '#lib/components/ui/textarea/index.js';
	import Source from '#lib/components/Source.svelte';
	import TrialSelect from '#lib/components/TrialSelect.svelte';
	import { catalog, type Listed } from '#lib/catalog.svelte.js';
	import { Refused, type CompileError } from '#lib/ctl.js';
	import { fleet } from '#lib/fleet.svelte.js';
	import type { Firewall } from '#lib/firewall.svelte.js';

	// The firewalls it is applied to: one, or every one at once.
	let { open = $bindable(false), targets }: { open: boolean; targets: Firewall[] } = $props();

	const busy = $derived(targets.some((firewall) => firewall.busy));
	const where = $derived(targets.length > 1 ? ` on ${targets.map((firewall) => firewall.name).join(' and ')}` : '');

	let name = $state('pasted.pfc');
	let source = $state('');
	let place = $state<'default' | 'first' | 'route'>('default');
	let route = $state('');
	let span = $state('10m');

	// What the last check or refused apply said of this source.
	let verdict = $state<{ ok: boolean; text: string; errors: CompileError[] } | null>(null);
	let working = $state(false);
	// The source is read, coloured and numbered, until it is being written.
	let editing = $state(false);
	const reading = $derived(source.trim() !== '' && !editing);
	const lines = $derived(source === '' ? 0 : source.replace(/\n$/, '').split('\n').length);

	const ready = $derived(name.trim() !== '' && source.trim() !== '' && (place !== 'route' || route.trim() !== ''));
	const policy = $derived({ name: name.trim(), source });

	async function load(event: Event) {
		const [file] = (event.currentTarget as HTMLInputElement).files ?? [];
		if (!file) return;
		name = file.name;
		source = await file.text();
		editing = false;
		verdict = null;
	}

	// The policies pulled from git, narrowed by what is typed: every word
	// has to be in its name, its description, a tag or a CVE.
	let wanted = $state('');
	let chosen = $state('');
	$effect(() => {
		if (open) catalog.load();
	});
	const offered = $derived.by(() => {
		const words = wanted.toLowerCase().split(/\s+/).filter(Boolean);
		return catalog.entries.filter((entry) => {
			const text = [entry.name, entry.meta.description, entry.meta.patches, ...entry.meta.tags, ...entry.meta.cves].join(' ').toLowerCase();
			return words.every((word) => text.includes(word));
		});
	});

	async function choose(entry: Listed) {
		try {
			source = await catalog.source(entry);
			name = chosen = entry.name;
			editing = false;
			verdict = null;
		} catch (error) {
			refused(error);
		}
	}

	const refused = (error: unknown) =>
		(verdict = { ok: false, text: error instanceof Error ? error.message : String(error), errors: error instanceof Refused ? error.errors : [] });

	async function check() {
		working = true;
		try {
			// Each firewall compiles it with the engine it runs: the first to refuse is shown.
			const checked = await Promise.all(targets.map(async (firewall) => ({ firewall, entry: (await firewall.ctl.check(policy)).entries[0] })));
			const failed = checked.find(({ entry }) => !entry.ok);
			const rules = checked[0].entry.rules.filter((rule) => rule !== '-');
			verdict = failed
				? { ok: false, text: `It does not compile${targets.length > 1 ? ` on ${failed.firewall.name}` : ''}`, errors: failed.entry.errors }
				: { ok: true, text: `It compiles${where}. ${rules.length ? `Rules: ${rules.join(', ')}` : 'It names no rule.'}`, errors: [] };
		} catch (error) {
			refused(error);
		} finally {
			working = false;
		}
	}

	async function apply() {
		working = true;
		const at = place === 'route' ? route.trim() : place === 'first' ? 'first' : null;
		try {
			await fleet.run(targets, `Applied ${policy.name}${span ? `, on trial for ${span}` : ''}`, (ctl) => ctl.apply(policy, { at, confirm: span || null }));
			open = false;
			verdict = null;
		} catch (error) {
			refused(error);
		} finally {
			working = false;
		}
	}

	const field = 'border-input bg-background focus-visible:ring-ring/50 select-field h-9 w-full rounded-md border pl-2.5 text-sm shadow-xs outline-none focus-visible:ring-3 dark:bg-input/30';
</script>

<!-- A panel down the left side, as tall as the window: the policy's whole
     source beside what is chosen of it. -->
<Dialog.Root bind:open>
	<Dialog.Content
		class="data-open:slide-in-from-left data-closed:slide-out-to-left top-0 left-0 flex h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col gap-4 rounded-none p-4 duration-200 data-closed:zoom-out-100 data-open:zoom-in-100 sm:max-w-[min(84rem,calc(100%_-_3rem))] sm:rounded-r-xl sm:p-6"
	>
		<Dialog.Header>
			<Dialog.Title>Apply a policy{where}</Dialog.Title>
			<Dialog.Description>It is compiled first: one that does not compile changes nothing.</Dialog.Description>
		</Dialog.Header>

		<div class="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto lg:grid-cols-[22rem_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:overflow-visible">
			<div class="flex min-w-0 flex-col gap-4 lg:min-h-0 lg:overflow-y-auto lg:pr-1">
				{#if catalog.entries.length}
					<div class="flex flex-col gap-2 lg:min-h-0 lg:flex-1">
						<Label for="policy-search">From git</Label>
						<Input id="policy-search" bind:value={wanted} placeholder="Search {catalog.entries.length} policies: a name, a tag, a CVE" />
						<ul class="max-h-56 min-h-24 overflow-y-auto rounded-md border lg:max-h-none lg:flex-1" aria-label="Policies from git">
							{#each offered as entry (entry.name)}
								<li class="border-b last:border-b-0">
									<button
										type="button"
										aria-pressed={chosen === entry.name}
										class="hover:bg-muted flex w-full flex-col gap-0.5 px-3 py-2 text-left {chosen === entry.name ? 'bg-muted' : ''}"
										onclick={() => choose(entry)}
									>
										<span class="flex flex-wrap items-center gap-x-2 gap-y-1">
											<span class="font-mono text-xs font-medium break-all">{entry.name}</span>
											{#if entry.meta.severity}<span class="bg-drop/15 rounded-full px-2 text-xs">{entry.meta.severity}</span>{/if}
											{#each entry.meta.cves as cve (cve)}<span class="text-muted-foreground font-mono text-xs">{cve}</span>{/each}
										</span>
										{#if entry.meta.description}<span class="text-muted-foreground text-xs">{entry.meta.description}</span>{/if}
									</button>
								</li>
							{:else}
								<li class="text-muted-foreground px-3 py-2 text-xs">None matches.</li>
							{/each}
						</ul>
					</div>
				{/if}

				<div class="grid gap-2">
					<Label for="policy-place">Where</Label>
					<select id="policy-place" bind:value={place} class={field}>
						<option value="default">The default: every packet no route claims</option>
						<option value="first">Run first: added to the end of the chain</option>
						<option value="route">A route: the packets it names</option>
					</select>
					{#if place === 'route'}
						<Input bind:value={route} class="font-mono" placeholder="tcp/22,10.1.0.0/16,if=eth0" aria-label="The route" />
					{/if}
				</div>
				<div class="grid gap-2">
					<Label for="policy-trial">When</Label>
					<TrialSelect id="policy-trial" bind:value={span} />
				</div>

				{#if verdict}
					<div class="rounded-lg border p-3 text-sm {verdict.ok ? 'border-good/40 bg-good/10' : 'border-destructive/40 bg-destructive/10'}" role="status">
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
			</div>

			<div class="flex min-h-[60dvh] min-w-0 flex-col gap-2 lg:min-h-0">
				<div class="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end">
					<div class="grid gap-2">
						<Label for="policy-name">Name</Label>
						<Input id="policy-name" bind:value={name} class="font-mono" placeholder="http/scrapers.pfc" />
					</div>
					<Input type="file" accept=".pfc,text/plain" onchange={load} aria-label="Read the policy from a file" class="sm:w-56" />
					<Button variant="outline" disabled={source.trim() === ''} onclick={() => (editing = !editing)}>{reading ? 'Edit' : 'Done'}</Button>
				</div>
				<div class="flex items-baseline justify-between">
					<Label for="policy-source">Source</Label>
					{#if lines}<span class="text-muted-foreground text-xs tabular-nums">{lines} {lines === 1 ? 'line' : 'lines'}</span>{/if}
				</div>
				{#if reading}
					<Source {source} class="bg-muted/40 min-h-0 flex-1 overflow-auto rounded-lg border p-3 sm:p-4" />
				{:else}
					<Textarea
						id="policy-source"
						bind:value={source}
						oninput={() => ((verdict = null), (editing = true))}
						spellcheck={false}
						class="min-h-0 flex-1 resize-none font-mono text-xs leading-relaxed md:text-xs"
						placeholder={'// @description What it blocks, and where.\nfilter {\n  decide pass;\n}'}
					/>
				{/if}
			</div>
		</div>

		<Dialog.Footer>
			<Button variant="outline" disabled={!ready || working} onclick={check}>Check it</Button>
			<Button disabled={!ready || working || busy} onclick={apply}>Apply</Button>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
