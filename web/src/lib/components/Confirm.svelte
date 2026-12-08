<script lang="ts">
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.js';
	import { confirming } from '#lib/confirm.svelte.js';

	const question = $derived(confirming.question);

	function answer() {
		const asked = confirming.question;
		confirming.question = null;
		// The command says for itself how it went.
		Promise.resolve(asked?.run()).catch(() => {});
	}
</script>

<AlertDialog.Root open={question !== null} onOpenChange={(open) => !open && (confirming.question = null)}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>{question?.title}</AlertDialog.Title>
			<AlertDialog.Description>{question?.description}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>Cancel</AlertDialog.Cancel>
			<AlertDialog.Action variant={question?.destructive ? 'destructive' : 'default'} onclick={answer}>
				{question?.action}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
