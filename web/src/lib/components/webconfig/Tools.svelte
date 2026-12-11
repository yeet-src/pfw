<script lang="ts">
	// The tools this page runs on the machine that serves it, and whether
	// each is there and has the access it needs: what `pfw doctor` says of
	// them in a fleet's directory. One that is missing is said here, before
	// the tab that needs it is opened.
	import { config } from '#lib/webconfig/config.svelte.js';

	type Tool = { name: string; state: 'ok' | 'warn' | 'fail'; what: string; fix: string };
	const FOR: Record<string, string> = {
		node: 'this page',
		ansible: 'a plan and a deploy',
		tailscale: 'From Tailscale',
		aws: 'From AWS',
		gh: 'the GitHub tab'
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

	const wanting = $derived((tools ?? []).filter((tool) => tool.state !== 'ok'));
	const dot = (state: Tool['state']) => (state === 'ok' ? 'bg-good' : state === 'warn' ? 'bg-caution' : 'bg-destructive');
</script>

{#if tools}
	<details class="group rounded-lg border px-3 py-2 text-sm" open={wanting.some((tool) => tool.state === 'fail')}>
		<summary class="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1">
			<span class="text-muted-foreground">On this machine</span>
			{#each tools as tool (tool.name)}
				<span class="flex items-center gap-1.5 font-mono text-xs" title="{tool.what}{tool.fix ? `: ${tool.fix}` : ''}">
					<span class="inline-block size-1.5 rounded-full {dot(tool.state)}"></span>{tool.name}
				</span>
			{/each}
			<span class="text-muted-foreground ml-auto text-xs">
				{wanting.length ? `${wanting.length} ${wanting.length === 1 ? 'wants' : 'want'} looking at` : 'all there'}
			</span>
		</summary>
		<table class="mt-2 w-full text-xs">
			<tbody>
				{#each tools as tool (tool.name)}
					<tr class="border-t">
						<td class="w-24 py-1.5 font-mono">
							<span class="mr-1.5 inline-block size-1.5 rounded-full {dot(tool.state)}"></span>{tool.name}
						</td>
						<td class="text-muted-foreground w-40 py-1.5">for {FOR[tool.name] ?? 'the fleet'}</td>
						<td class="py-1.5 {tool.state === 'fail' ? 'text-destructive' : ''}">{tool.what}</td>
						<td class="text-muted-foreground py-1.5">{tool.fix}</td>
					</tr>
				{/each}
			</tbody>
		</table>
		<div class="mt-1 flex items-center gap-3 text-xs">
			<button type="button" class="hover:text-foreground text-muted-foreground underline" disabled={asking} onclick={() => ask(true)}>{asking ? 'Asking…' : 'Ask again'}</button>
			<span class="text-muted-foreground">pfw doctor says the same, in the fleet's directory.</span>
		</div>
	</details>
{/if}
