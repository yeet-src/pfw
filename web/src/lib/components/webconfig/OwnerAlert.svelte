<script lang="ts">
	// Machines another fleet deployed to last. A deploy from here stops at one,
	// so whether to claim it for this fleet is asked where it is seen to be
	// another's, a machine at a time, and carried out by the next deploy.
	import { Button } from '#lib/components/ui/button/index.js';
	import ArrowIcon from '@lucide/svelte/icons/arrow-right-left';
	import { confirm } from '#lib/confirm.svelte.js';
	import { config, type Fleet, type Machine } from '#lib/webconfig/config.svelte.js';
	import { otherFleet } from '#lib/webconfig/live.svelte.js';
	import type { Owner } from '#lib/webconfig/status.js';

	let { fleet }: { fleet: Fleet } = $props();

	type Theirs = { machine: Machine; owner: Owner };
	const theirs = $derived(
		fleet.machines.flatMap((machine): Theirs[] => {
			const owner = otherFleet(fleet, machine);
			return owner ? [{ machine, owner }] : [];
		})
	);
	const undecided = $derived(theirs.filter(({ machine }) => !config.claim.includes(machine.name)));
	const chosen = $derived(theirs.filter(({ machine }) => config.claim.includes(machine.name)));

	const called = (owner: Owner) => (owner.name ? `the fleet “${owner.name}”` : 'another fleet');
	const when = (owner: Owner) => (owner.at ? owner.at.replace('T', ' ').replace(/:\d\dZ$/, ' UTC') : '');
	const SHOWN = 5;

	function claim(list: Theirs[]) {
		const one = list.length === 1 ? list[0] : null;
		confirm({
			title: one ? `Claim ${one.machine.name} for this fleet?` : `Claim ${list.length} machines for this fleet?`,
			description: `At the next deploy, this fleet's settings replace what runs there now. After that, deploys from ${one ? called(one.owner) : 'the other fleet'} stop at ${one ? 'it' : 'them'}. Nothing changes until you deploy.`,
			action: 'Claim',
			run: () => {
				config.claim = [...new Set([...config.claim, ...list.map(({ machine }) => machine.name)])];
			}
		});
	}
	const undo = (name: string) => (config.claim = config.claim.filter((each) => each !== name));
</script>

{#if undecided.length}
	<div class="bg-caution/10 border-caution/50 grid gap-3 rounded-lg border px-4 py-3 text-sm" role="alert">
		<div class="flex flex-wrap items-start gap-x-3 gap-y-2">
			<ArrowIcon class="text-caution mt-0.5 size-4 shrink-0" />
			<div class="min-w-0 flex-1">
				<p class="font-medium">
					{undecided.length === 1 ? `${undecided[0].machine.name} belongs to ${called(undecided[0].owner)}` : `${undecided.length} machines belong to another fleet`}
				</p>
				<p class="text-muted-foreground">
					{#if undecided.length === 1}Last deployed {when(undecided[0].owner)}{undecided[0].owner.by ? ` by ${undecided[0].owner.by}` : ''}.{' '}{/if}A deploy from here stops at {undecided.length === 1 ? 'it' : 'them'} unless you claim {undecided.length === 1 ? 'it' : 'them'} for this fleet.
				</p>
			</div>
			<Button size="sm" variant="outline" onclick={() => claim(undecided)}>{undecided.length === 1 ? 'Claim for this fleet' : `Claim all ${undecided.length} for this fleet`}</Button>
		</div>
		{#if undecided.length > 1}
			<ul class="divide-y border-t pl-7">
				{#each undecided.slice(0, SHOWN) as each (each.machine.name)}
					<li class="flex flex-wrap items-center gap-x-3 py-1.5">
						<span class="font-medium">{each.machine.name}</span>
						<span class="text-muted-foreground text-xs">{called(each.owner)}, last deployed {when(each.owner)}</span>
						<Button class="ml-auto" size="sm" variant="outline" onclick={() => claim([each])}>Claim</Button>
					</li>
				{/each}
			</ul>
			{#if undecided.length > SHOWN}<p class="text-muted-foreground pl-7 text-xs">And {undecided.length - SHOWN} more: open a machine below to claim only that one.</p>{/if}
		{/if}
	</div>
{/if}
{#each chosen as { machine, owner } (machine.name)}
	<div class="flex flex-wrap items-center gap-3 rounded-lg border px-4 py-2 text-sm">
		<ArrowIcon class="text-muted-foreground size-4" />
		<span><span class="font-medium">{machine.name}</span> will be claimed from {called(owner)} at the next deploy.</span>
		<Button class="ml-auto" size="sm" variant="outline" onclick={() => undo(machine.name)}>Undo</Button>
	</div>
{/each}
