<script lang="ts">
	// One machine's interfaces: what it says it has, to tick, with the one its
	// traffic comes in on marked. A machine that does not answer is typed for.
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { config, type Machine } from '#lib/webconfig/config.svelte.js';

	let { machine, value, inherited, pick }: { machine: Machine; value: string; inherited: string; pick: (interfaces: string) => void } = $props();

	let open = $state(false);
	let asking = $state(false);
	let has = $state<{ main: string; names: string[] } | null>(null);
	let silent = $state('');
	const on = $derived((value || inherited).split(/\s+/).filter(Boolean));
	// One that is set and the machine does not have is listed too: it can be unticked.
	const names = $derived(has ? [...new Set([...has.names, ...on])] : []);

	async function change() {
		open = true;
		if (has || asking) return;
		asking = true;
		silent = '';
		try {
			has = await config.api<{ main: string; names: string[] }>('GET', `/api/interfaces?name=${encodeURIComponent(machine.name)}`);
		} catch (error) {
			silent = (error as Error).message;
		} finally {
			asking = false;
		}
	}
	const turn = (name: string, to: boolean) => pick((to ? [...on, name] : on.filter((each) => each !== name)).join(' '));
</script>

<div class="grid gap-2.5 px-4 py-3 text-sm">
	<div class="flex flex-wrap items-center gap-3">
		<span class="font-medium">{machine.name}</span>
		<span class="text-muted-foreground ml-auto">
			{#if on.length}<span class="text-foreground font-mono text-xs">{on.join(', ')}</span>{#if !value} from the group{/if}{:else}<span class="text-caution">not set</span>{/if}
		</span>
		{#if !open}<Button size="sm" variant="outline" type="button" onclick={change}>{on.length ? 'Change' : 'Choose'}</Button>{:else}<Button size="sm" variant="outline" type="button" onclick={() => (open = false)}>Done</Button>{/if}
	</div>
	{#if open}
		{#if asking}
			<p class="text-muted-foreground">Asking {machine.name} which it has…</p>
		{:else if has}
			<div class="flex flex-wrap gap-2">
				{#each names as name (name)}
					<label class="flex items-center gap-2 rounded-lg border px-3 py-1.5 {on.includes(name) ? 'border-foreground/50 bg-muted/50' : ''}">
						<input type="checkbox" checked={on.includes(name)} disabled={on.includes(name) && on.length === 1} onchange={(event) => turn(name, event.currentTarget.checked)} />
						<span class="font-mono text-xs">{name}</span>
						{#if name === has.main}<span class="text-muted-foreground text-xs">main connection</span>{:else if !has.names.includes(name)}<span class="text-caution text-xs">not on this machine</span>{/if}
					</label>
				{/each}
			</div>
		{:else}
			<p class="text-muted-foreground text-xs">It could not be asked: {silent}. Type the names, with spaces between.</p>
			<Input class="max-w-xs font-mono" placeholder="eth0" aria-label="Interfaces of {machine.name}" value={on.join(' ')} oninput={(event) => pick(event.currentTarget.value.trim())} />
		{/if}
	{/if}
</div>
