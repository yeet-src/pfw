<script lang="ts">
	// A policy, chosen from all there are: found by name or by what it does, in a
	// list of its own that scrolls, under the headings the remotes file them by.
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Dialog from '#lib/components/ui/dialog/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import type { Policy } from '#lib/webconfig/config.svelte.js';

	let {
		id = undefined,
		value = '',
		policies,
		label = 'Choose a policy',
		main = false,
		without = [],
		pick
	}: { id?: string; value?: string; policies: Policy[]; label?: string; main?: boolean; without?: string[]; pick: (name: string) => void } = $props();

	let open = $state(false);
	let search = $state('');
	let at = $state(0);
	let list = $state<HTMLElement | null>(null);

	const chosen = $derived(policies.find((policy) => policy.name === value));
	const shown = $derived.by(() => {
		const words = search.toLowerCase().split(/\s+/).filter(Boolean);
		return policies.filter((policy) => !without.includes(policy.name) && words.every((word) => `${policy.name} ${policy.description}`.toLowerCase().includes(word)));
	});
	// Where a policy is from, and the directory it is filed in.
	function shelf(name: string) {
		const [remote, path] = name.includes(':') ? [name.slice(0, name.indexOf(':')), name.slice(name.indexOf(':') + 1)] : ['', name];
		const directory = path.includes('/') ? path.slice(0, path.indexOf('/')) : '';
		return remote ? `${directory || 'other'}\n${remote}` : "This fleet's own\n";
	}
	const shelves = $derived.by(() => {
		const found = new Map<string, { policy: Policy; at: number }[]>();
		shown.forEach((policy, index) => found.set(shelf(policy.name), [...(found.get(shelf(policy.name)) ?? []), { policy, at: index }]));
		return [...found];
	});
	// One of a remote that was not pulled on this machine is not listed, and can
	// be named all the same.
	const typed = $derived(search.trim());
	const unlisted = $derived(/^\S+\.pfc$/.test(typed) && !policies.some((policy) => policy.name === typed));

	function choose(name: string) {
		pick(name);
		open = false;
	}
	function show() {
		search = '';
		at = Math.max(0, shown.findIndex((policy) => policy.name === value));
		open = true;
	}
	function key(event: KeyboardEvent) {
		if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			at = Math.min(Math.max(at + (event.key === 'ArrowDown' ? 1 : -1), 0), Math.max(shown.length - 1, 0));
			list?.querySelector(`[data-at="${at}"]`)?.scrollIntoView({ block: 'nearest' });
		} else if (event.key === 'Enter') {
			event.preventDefault();
			if (shown[at]) choose(shown[at].name);
			else if (unlisted) choose(typed);
		}
	}
</script>

{#if value}
	<div class="flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3">
		<div class="min-w-0 flex-1">
			<p class="truncate font-mono text-sm font-medium">{value}</p>
			<p class="text-muted-foreground text-sm">{chosen ? chosen.description || 'It does not say what it is for.' : 'Not in the policies on this machine.'}</p>
		</div>
		<Button {id} size="sm" variant="outline" type="button" onclick={show}>Change</Button>
		<Button size="sm" variant="outline" type="button" onclick={() => pick('')}>Remove</Button>
	</div>
{:else}
	<Button {id} class="w-fit" variant={main ? 'default' : 'outline'} type="button" onclick={show}>{label}</Button>
{/if}

<Dialog.Root bind:open>
	<Dialog.Content class="flex max-h-[80dvh] flex-col gap-4 sm:max-w-2xl">
		<Dialog.Header>
			<Dialog.Title>Choose a policy</Dialog.Title>
			<Dialog.Description>{policies.length} to choose from. Each says what it blocks.</Dialog.Description>
		</Dialog.Header>
		<Input placeholder="Search by name or what it does" aria-label="Search the policies" autofocus bind:value={search} oninput={() => (at = 0)} onkeydown={key} />
		<div class="-mx-2 min-h-40 flex-1 overflow-y-auto px-2" bind:this={list}>
			{#each shelves as [name, held] (name)}
				{@const [title, remote] = name.split('\n')}
				<!-- A bar across the list, over what scrolls under it. -->
				<h3 class="bg-muted sticky top-0 z-10 mt-4 mb-1 flex items-baseline gap-2 rounded-md border px-3 py-1.5 text-xs first:mt-0">
					<span class="font-semibold tracking-wide uppercase">{title}</span>
					{#if remote}<span class="text-muted-foreground">from {remote}</span>{/if}
					<span class="text-muted-foreground ml-auto tabular-nums">{held.length}</span>
				</h3>
				{#each held as each (each.policy.name)}
					<button
						type="button"
						data-at={each.at}
						class="grid w-full gap-0.5 rounded-md px-3 py-2 text-left scroll-mt-10 {at === each.at ? 'bg-muted/60 ring-foreground/20 ring-1 ring-inset' : 'hover:bg-muted/40'}"
						onclick={() => choose(each.policy.name)}
					>
						<span class="flex items-center gap-2 font-mono text-sm">
							<span class="truncate">{each.policy.name.slice(each.policy.name.indexOf(':') + 1)}</span>
							{#if each.policy.name === value}<span class="text-muted-foreground font-sans text-xs">chosen now</span>{/if}
						</span>
						<span class="text-muted-foreground text-sm">{each.policy.description}</span>
					</button>
				{/each}
			{:else}
				{#if !unlisted}<p class="text-muted-foreground py-8 text-center text-sm">No policy matches.</p>{/if}
			{/each}
			{#if unlisted}
				<button type="button" class="hover:bg-muted/60 grid w-full gap-0.5 rounded-md border px-3 py-2 text-left" onclick={() => choose(typed)}>
					<span class="font-mono text-sm">Use {typed}</span>
					<span class="text-muted-foreground text-sm">It is not in the list. It may be from a remote that has not been pulled on this machine.</span>
				</button>
			{/if}
		</div>
	</Dialog.Content>
</Dialog.Root>
