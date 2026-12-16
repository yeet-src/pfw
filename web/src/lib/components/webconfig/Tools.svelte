<script lang="ts">
	// The tools this page runs on the machine that serves it, and whether
	// each is there and has the access it needs: what `pfw doctor` says of
	// them in a fleet's directory. `missing` is the top of the page: nothing,
	// unless a deploy cannot run without it. The list is under Settings.
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import TriangleAlertIcon from '@lucide/svelte/icons/triangle-alert';
	import { config } from '#lib/webconfig/config.svelte.js';

	let { missing = false }: { missing?: boolean } = $props();

	type Tool = { name: string; state: 'ok' | 'warn' | 'fail'; what: string; fix: string };
	const FOR: Record<string, string> = {
		node: 'this page',
		ansible: 'planning and deploying',
		tailscale: 'adding machines from Tailscale',
		aws: 'adding machines from AWS',
		gh: 'setting up GitHub'
	};

	let tools = $state<Tool[] | null>(null);
	let asking = $state(false);
	async function ask(again = false) {
		asking = true;
		try {
			tools = (await config.api<{ tools: Tool[] }>('GET', `/api/tools${again ? '?again=true' : ''}`)).tools;
		} catch {
			// Asked again when the page is next opened.
		} finally {
			asking = false;
		}
	}
	$effect(() => {
		if (config.fleet && !tools && !asking) void ask();
	});

	const failed = $derived((tools ?? []).filter((tool) => tool.state === 'fail'));
	const dot = (state: Tool['state']) => (state === 'ok' ? 'bg-good' : state === 'warn' ? 'bg-caution' : 'bg-destructive');
</script>

{#if missing}
	{#each failed as tool (tool.name)}
		<Alert.Root variant="destructive">
			<TriangleAlertIcon />
			<Alert.Title><span class="font-mono">{tool.name}</span>, needed for {FOR[tool.name] ?? 'the fleet'}: {tool.what}</Alert.Title>
			{#if tool.fix}<Alert.Description>{tool.fix}</Alert.Description>{/if}
		</Alert.Root>
	{/each}
{:else}
	<Card.Root class="min-w-0">
		<Card.Header>
			<Card.Title>Tools</Card.Title>
			<Card.Description>The commands this page uses on the machine it runs on. Only node and ansible are needed to deploy.</Card.Description>
			<Card.Action><Button size="sm" variant="outline" disabled={asking} onclick={() => ask(true)}>{asking ? 'Checking…' : 'Check again'}</Button></Card.Action>
		</Card.Header>
		<Card.Content class="divide-y">
			{#each tools ?? [] as tool (tool.name)}
				<div class="grid gap-x-4 gap-y-0.5 py-3 first:pt-0 last:pb-0 sm:grid-cols-[8rem_1fr]">
					<span class="font-mono"><span class="mr-2 inline-block size-2 rounded-full {dot(tool.state)}"></span>{tool.name}</span>
					<span>
						<span class={tool.state === 'fail' ? 'text-destructive' : ''}>{tool.what}</span>
						<span class="text-muted-foreground block text-xs">For {FOR[tool.name] ?? 'the fleet'}.{tool.fix ? ` ${tool.fix}` : ''}</span>
					</span>
				</div>
			{:else}
				<p class="text-muted-foreground">Checking…</p>
			{/each}
		</Card.Content>
	</Card.Root>
{/if}
