<script lang="ts">
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import * as Table from '#lib/components/ui/table/index.js';
	import { config, type Fleet, type Remote } from '#lib/webconfig/config.svelte.js';

	let { fleet }: { fleet: Fleet } = $props();

	// As edited, until saved; what the files hold again after that.
	let listed = $state<Remote[]>([]);
	$effect(() => {
		listed = $state.snapshot(fleet.remotes);
	});

	const save = () => config.act('Saved inventory/group_vars/all.yml', '/api/remotes', { remotes: listed.filter((remote) => remote.name || remote.url) });
</script>

<Card.Root class="min-w-0">
	<Card.Header>
		<Card.Title>Remotes</Card.Title>
		<Card.Description>
			Other git repositories to take policies from. Pin each to a commit or tag, so every machine gets the same rules. A policy from one is named
			<code>REMOTE:PATH</code>.
		</Card.Description>
	</Card.Header>
	<Card.Content class="grid gap-4">
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head class="w-32">Name</Table.Head>
					<Table.Head>URL</Table.Head>
					<Table.Head class="w-36">Pinned to</Table.Head>
					<Table.Head></Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each listed as remote, at (at)}
					<Table.Row>
						<Table.Cell><Input class="font-mono" placeholder="name" bind:value={remote.name} /></Table.Cell>
						<Table.Cell><Input class="font-mono" placeholder="https://github.com/acme/rules.git" bind:value={remote.url} /></Table.Cell>
						<Table.Cell><Input class="font-mono" placeholder="a commit or a tag" bind:value={remote.ref} /></Table.Cell>
						<Table.Cell class="text-right"><Button size="sm" variant="outline" onclick={() => listed.splice(at, 1)}>Remove</Button></Table.Cell>
					</Table.Row>
				{:else}
					<Table.Row><Table.Cell colspan={4} class="text-muted-foreground text-center">No remotes. Every policy is the fleet's own, from its policies/ directory.</Table.Cell></Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
		<div class="flex gap-2">
			<Button variant="outline" onclick={() => listed.push({ name: '', url: '', ref: '' })}>Add a remote</Button>
			<Button disabled={config.busy} onclick={save}>Save</Button>
		</div>
	</Card.Content>
</Card.Root>
