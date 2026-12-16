<script lang="ts">
	// What a deploy from GitHub Actions needs: the repository, the runner the
	// workflows run on, the SSH key as a secret, and the environment a deploy
	// waits on. The first two are the fleet's files and git's. The last two
	// are GitHub's, set with the gh command where the server runs, as the
	// account it is logged in to there.
	import { Button } from '#lib/components/ui/button/index.js';
	import * as Card from '#lib/components/ui/card/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import { Label } from '#lib/components/ui/label/index.js';
	import { config, selectField, type Fleet } from '#lib/webconfig/config.svelte.js';
	import { confirm } from '#lib/confirm.svelte.js';

	let { fleet }: { fleet: Fleet } = $props();

	let origin = $derived(fleet.origin);
	// A deploy is SSH from the runner to every machine. A runner of GitHub's is
	// on the internet, so it joins the tailnet for the job, or the machines
	// take SSH from anywhere; a runner of yours is inside the network already.
	const HOSTED = 'ubuntu-latest';
	const REACH = [
		{ id: 'tailnet', label: "GitHub's runner, joining your tailnet", about: 'It joins as a tagged device for the length of a job and is gone after. Nothing of yours is open to the internet, and there is no runner to keep.' },
		{ id: 'own', label: 'A runner of yours, inside the network', about: 'A self-hosted runner that reaches the machines already. It runs what the repository says, inside your network: keep it to this repository.' },
		{ id: 'direct', label: "GitHub's runner, directly", about: 'The machines must take SSH from the internet. Most should not.' }
	] as const;
	type Reach = (typeof REACH)[number]['id'];
	// A federated identity, as two variables; or an OAuth client set by hand, as two secrets.
	const joined = $derived(
		(fleet.gh.variables.includes('TS_CLIENT_ID') && fleet.gh.variables.includes('TS_AUDIENCE')) ||
			(fleet.gh.secrets.includes('TS_OAUTH_CLIENT_ID') && fleet.gh.secrets.includes('TS_OAUTH_SECRET'))
	);
	// Where a federated identity is made, and the repository it is to trust,
	// as GitHub names it in the token it gives a job.
	const CONSOLE = 'https://console.tailscale.com/admin/settings/trust-credentials';
	const repository = $derived(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(fleet.origin)?.[1] ?? '');
	// GitHub says how it names the repository, when gh can ask: an
	// organization can have it carry the owner's and the repository's IDs.
	const subject = $derived(`${fleet.gh.subject?.prefix || `repo:${repository || 'OWNER/REPO'}`}:*`);
	const template = $derived(fleet.gh.subject?.claims ?? []);
	const copy = (text: string) => navigator.clipboard?.writeText(text);
	// What the fleet's files and the repository's secrets say; a choice made
	// here and not yet carried out holds until it is.
	let chosen = $state<Reach | null>(null);
	const reach = $derived<Reach>(chosen ?? (fleet.runner !== HOSTED ? 'own' : joined ? 'tailnet' : 'direct'));
	let other = $state('');
	let ts = $state({ clientId: '', audience: '', tags: 'tag:ci' });
	async function choose(to: Reach) {
		chosen = to;
		if (to === 'own') {
			if (fleet.runner === HOSTED) await run('self-hosted');
		} else if (fleet.runner !== HOSTED) await run(HOSTED);
	}
	let key = $state('~/.ssh/id_ed25519');

	// On GitHub the page acts as the account gh is logged in to: say whose.
	const able = $derived(!!fleet.gh.account && !!fleet.origin);
	const why = $derived(
		!fleet.gh.installed
			? 'The gh command is not installed where this page is served from.'
			: !fleet.gh.account
				? 'The gh command is not logged in where this page is served from: gh auth login, there.'
				: !fleet.origin
					? 'Name the repository first.'
					: ''
	);

	const name = () => config.act(origin.trim() ? `origin is ${origin.trim()}` : 'The fleet has no repository on GitHub', '/api/github/origin', { url: origin.trim() });
	const run = (runner: string) => config.act(`The workflows run on ${runner}`, '/api/github/runner', { runner });
	const push = () =>
		confirm({
			title: `Push ${fleet.branch} to GitHub?`,
			description: `git push -u origin ${fleet.branch}, to ${fleet.origin}. A push to the branch the deploy workflow watches starts a deploy.`,
			action: 'Push',
			run: () => config.act((answer) => answer.said ?? 'pushed', '/api/github/push', {})
		});
	const send = () =>
		confirm({
			title: 'Send the deploy key to GitHub?',
			description: `The private key in ${key} is set as the secret PFW_DEPLOY_KEY of ${fleet.origin}, as ${fleet.gh.account}. The workflows log in to the machines with it.`,
			action: 'Send the key',
			run: () => config.act('PFW_DEPLOY_KEY is set', '/api/github/key', { file: key.trim() })
		});
	const tailscale = () =>
		confirm({
			title: 'Give the repository the Tailscale identity?',
			description: `The client ID and the audience are set as the variables TS_CLIENT_ID and TS_AUDIENCE of ${fleet.origin}, as ${fleet.gh.account}, with the tag ${ts.tags.trim() || 'tag:ci'} as TS_TAGS. Neither is a secret. The workflows join the tailnet with them.`,
			action: 'Set them',
			run: async () => {
				if (await config.act('The runner joins the tailnet for each job', '/api/github/tailscale', { clientId: ts.clientId.trim(), audience: ts.audience.trim(), tags: ts.tags.trim() })) ts = { clientId: '', audience: '', tags: ts.tags };
			}
		});
	const environment = () =>
		confirm({
			title: 'Make the environment production?',
			description: `It is made in ${fleet.origin}, as ${fleet.gh.account}. A deploy waits on it: give it reviewers on GitHub to approve each one.`,
			action: 'Make it',
			run: () => config.act('The environment production is there', '/api/github/environment', {})
		});
</script>

<Card.Root class="min-w-0">
	<Card.Header>
		<Card.Title>Deploy from GitHub</Card.Title>
		<Card.Description>
			Optional. A pull request shows the plan, and merging it deploys, so changes are reviewed before they reach a machine.
		</Card.Description>
	</Card.Header>
	<Card.Content class="grid gap-6">
		<form
			class="grid gap-1.5"
			onsubmit={(event) => {
				event.preventDefault();
				void name();
			}}
		>
			<Label for="origin">1. Repository</Label>
			<div class="flex flex-wrap gap-2">
				<Input id="origin" class="w-[28rem] max-w-full font-mono" placeholder="git@github.com:acme/fleet.git" bind:value={origin} />
				<Button type="submit" variant="outline" disabled={config.busy || origin.trim() === fleet.origin}>Save</Button>
				<Button type="button" variant="outline" disabled={config.busy || !fleet.origin} onclick={push}>Push {fleet.branch}…</Button>
			</div>
			<p class="text-muted-foreground text-xs">Where this fleet is pushed, with the git access of the machine this page runs on.</p>
		</form>

		{#if !fleet.origin}
			<p class="text-muted-foreground border-t pt-5 text-sm">Save a repository to set up the rest.</p>
		{:else}
		<!-- A deploy is SSH from the runner to every machine: the choice is how it gets there. -->
		<div class="grid gap-2">
			<Label>2. How GitHub reaches your machines</Label>
			<p class="text-muted-foreground text-xs">A deploy logs in to each machine over SSH, so it has to run somewhere that can reach them.</p>
			<div class="grid gap-2">
				{#each REACH as way (way.id)}
					<label class="flex cursor-pointer gap-3 rounded-lg border p-3 {reach === way.id ? 'border-foreground/40 bg-muted/40' : ''}">
						<input class="mt-1" type="radio" name="reach" checked={reach === way.id} disabled={config.busy} onchange={() => choose(way.id)} />
						<span class="grid gap-0.5">
							<span class="text-sm font-medium">{way.label}</span>
							<span class="text-muted-foreground max-w-prose text-xs">{way.about}</span>
						</span>
					</label>
				{/each}
			</div>
			<span class="text-muted-foreground font-mono text-xs">runs-on: {fleet.runner || 'none'}</span>

			{#if reach === 'tailnet'}
				<div class="bg-muted/40 grid gap-2 rounded-lg border p-3">
					{#if !fleet.tailnetStep}
						<p class="text-destructive text-sm">
							This fleet's workflows have no step that joins a tailnet: they were made by an older pfw. Take the three files of <code>.github/workflows/</code> from a
							fleet that <code>pfw new</code> makes now.
						</p>
					{/if}
					<p class="text-sm">
						{#if joined}
							The repository has the Tailscale identity: a job joins the tailnet before it logs in to a machine.
						{:else}
							The repository does not have a Tailscale identity yet. Until it does, a job does not join the tailnet.
						{/if}
					</p>
					<p class="text-sm">
						Tailscale is told to trust this repository's jobs, so there is no secret to keep. It is done once, in Tailscale's console:
					</p>
					<ol class="grid list-decimal gap-1.5 pl-5 text-sm">
						<li>
							<a class="font-medium underline" href={CONSOLE} target="_blank" rel="noreferrer">Open Trust credentials in Tailscale's console</a>, and choose
							<span class="font-medium">Credential</span>, then <span class="font-medium">OpenID Connect</span>.
						</li>
						<li>For the <span class="font-medium">Issuer</span>, choose GitHub.</li>
						<li>
							For the <span class="font-medium">Subject</span>, enter
							<button type="button" class="bg-background rounded border px-1.5 py-0.5 font-mono text-xs" title="Copy" onclick={() => copy(subject)}>{subject}</button>
							{#if !repository}<span class="text-muted-foreground"> with the repository named above in place of OWNER/REPO</span>{/if}
							{#if template.length}
								<span class="text-muted-foreground">
									— but this repository names its jobs by a template of its own, the claims {template.join(', ')} joined by colons: enter those, with * for
									any part that varies.</span
								>
							{/if}
						</li>
						<li>
							Give it the scope to write <span class="font-medium">auth keys</span>, and the tag
							<button type="button" class="bg-background rounded border px-1.5 py-0.5 font-mono text-xs" title="Copy" onclick={() => copy(ts.tags.trim() || 'tag:ci')}>{ts.tags.trim() || 'tag:ci'}</button>.
						</li>
						<li>Choose <span class="font-medium">Generate credential</span>, and bring back the two values it shows:</li>
					</ol>
					<div class="flex flex-wrap items-center gap-2">
						<Input class="w-64 font-mono" placeholder="Client ID" aria-label="The Tailscale client ID" bind:value={ts.clientId} />
						<Input class="w-80 font-mono" placeholder="Audience: api.tailscale.com/…" aria-label="The Tailscale audience" bind:value={ts.audience} />
						<Input class="w-28 font-mono" placeholder="tag:ci" aria-label="The tag the runner takes on the tailnet" bind:value={ts.tags} />
						<Button variant="outline" disabled={config.busy || !able || !ts.clientId.trim() || !ts.audience.trim()} onclick={tailscale}>Give them to GitHub…</Button>
					</div>
					<p class="text-muted-foreground max-w-prose text-xs">
						The subject is every job of this repository. To trust only a deploy, end it <code>:environment:production</code> in place of <code>:*</code>, and a
						plan on a pull request then does not join. The tag has to exist in the tailnet's policy, and be let to reach the machines' SSH port and nothing else.
					</p>
				</div>
			{:else if reach === 'own'}
				<div class="flex flex-wrap items-center gap-2">
					<Input class="w-64 font-mono" placeholder="self-hosted, or [self-hosted, linux]" bind:value={other} />
					<Button variant="outline" disabled={config.busy || !other.trim() || other.trim() === fleet.runner} onclick={() => run(other.trim())}>Use this label</Button>
				</div>
			{/if}
		</div>

		<div class="grid gap-5">
			<div class="grid gap-1.5">
				<Label for="key">3. SSH key</Label>
				<div class="flex flex-wrap gap-2">
					<Input id="key" class="w-80 font-mono" bind:value={key} />
					<Button variant="outline" disabled={config.busy || !able || !key.trim()} onclick={send}>Send to GitHub…</Button>
				</div>
				<p class="text-muted-foreground max-w-prose text-xs">
					The private key GitHub logs in to the machines with: a file on the machine this page runs on, whose public key the machines accept. By hand: <code>gh secret set PFW_DEPLOY_KEY &lt; KEYFILE</code>
				</p>
			</div>
			<div class="grid gap-1.5">
				<Label>4. Approval</Label>
				<div><Button variant="outline" disabled={config.busy || !able} onclick={environment}>Create the environment…</Button></div>
				<p class="text-muted-foreground max-w-prose text-xs">Deploys wait for the <code>production</code> environment. Create it here, then add reviewers on GitHub if each deploy should be approved.</p>
			</div>
			<p class="text-muted-foreground text-xs">
				{#if why}<span class="text-destructive">{why}</span>{:else}These two are set on GitHub as <span class="text-foreground font-medium">{fleet.gh.account}</span>, the account gh is logged in to where this page runs.{/if}
			</p>
		</div>
		{/if}
	</Card.Content>
</Card.Root>
