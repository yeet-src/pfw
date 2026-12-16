<script lang="ts">
	// A machine SSH does not let the deploy in to is a machine that will not be
	// protected, however fine the rest of it looks: said loudly, with what to do.
	// A refused login is nearly always the wrong user, so that is asked here.
	import * as Alert from '#lib/components/ui/alert/index.js';
	import { Button } from '#lib/components/ui/button/index.js';
	import { Input } from '#lib/components/ui/input/index.js';
	import CircleAlertIcon from '@lucide/svelte/icons/circle-alert';
	import { config, type Machine } from '#lib/webconfig/config.svelte.js';
	import { live } from '#lib/webconfig/live.svelte.js';

	let { machines, added }: { machines: Machine[]; added: string[] } = $props();

	const how = (machine: Machine) => live.probed[machine.name]?.state;
	const refused = $derived(machines.filter((machine) => how(machine) === 'no-login'));
	// A machine that was fine can be down for a while, and its row says so. One
	// just added that nothing reaches was most likely never reachable.
	const others = $derived(machines.filter((machine) => how(machine) === 'host-key' || (how(machine) === 'unreachable' && added.includes(machine.name))));

	const who = (machine: Machine) => (machine.where.includes('@') ? machine.where.split('@')[0] : '');
	const names = (list: Machine[]) => (list.length > 4 ? `${list.slice(0, 4).map((machine) => machine.name).join(', ')} and ${list.length - 4} more` : list.map((machine) => machine.name).join(', '));
	const tried = $derived([...new Set(refused.map(who))]);

	let user = $state('');
	let trying = $state(false);
	async function again(event?: SubmitEvent) {
		event?.preventDefault();
		trying = true;
		const list = refused.map((machine) => machine.name);
		const as = user.trim();
		for (const name of list) {
			if (as && !(await config.act(`Trying ${name} as ${as}`, '/api/hosts/user', { name, user: as }))) break;
			await live.ask(name);
		}
		trying = false;
	}

	let box = $state<HTMLElement | null>(null);
	$effect(() => {
		if (box && added.length) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
	});
</script>

{#if refused.length || others.length || trying}
	<div class="grid gap-3" bind:this={box}>
		{#if refused.length || trying}
			<Alert.Root variant="destructive" class="border-destructive/60 bg-destructive/10">
				<CircleAlertIcon />
				<Alert.Title>{trying ? 'Trying to log in again…' : `SSH login refused on ${names(refused)}`}</Alert.Title>
				<Alert.Description class="text-foreground">
					<p>
						{#if tried.length === 1 && tried[0]}It does not accept the user <span class="font-mono">{tried[0]}</span> with your SSH key.{:else if tried.length === 1}No login user was set, so your own username was tried.{/if}
						pfw cannot be installed or deployed there until this works.
					</p>
					<form class="mt-2 flex flex-wrap items-center gap-2" onsubmit={again}>
						<label for="login-user" class="text-sm">Log in as</label>
						<Input id="login-user" class="h-8 w-40 font-mono" list="login-users" placeholder="admin" autocomplete="off" bind:value={user} />
						<datalist id="login-users"><option value="admin">Debian</option><option value="ubuntu">Ubuntu</option><option value="ec2-user">Amazon Linux</option></datalist>
						<Button size="sm" type="submit" disabled={trying || config.busy}>{trying ? 'Trying…' : 'Try again'}</Button>
					</form>
					<p class="text-muted-foreground mt-1 text-xs">On AWS: admin on Debian, ubuntu on Ubuntu, ec2-user on Amazon Linux. If the user is right, the machine does not have your SSH key.</p>
				</Alert.Description>
			</Alert.Root>
		{/if}
		{#each others as machine (machine.name)}
			<Alert.Root variant="destructive" class="border-destructive/60 bg-destructive/10">
				<CircleAlertIcon />
				<Alert.Title>{how(machine) === 'host-key' ? `The SSH host key of ${machine.name} is not the one saved` : `${machine.name} cannot be reached over SSH`}</Alert.Title>
				<Alert.Description class="text-foreground">
					{#if how(machine) === 'host-key'}
						<p>If the machine was rebuilt, remove it from the fleet and add it again. If it was not, find out why before you go on.</p>
					{:else}
						<p>Check that it is running, and that its firewall or AWS security group lets this machine in on the SSH port.</p>
					{/if}
				</Alert.Description>
			</Alert.Root>
		{/each}
	</div>
{/if}
