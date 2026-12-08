<script lang="ts">
	import { pieces, type Kind, type Piece } from '#lib/pfc.js';

	// A policy's source, numbered by line and coloured by what each piece
	// is. The colours are the page's own inks, so they hold in light and dark.
	let { source, class: klass = '' }: { source: string; class?: string } = $props();

	const INK: Record<Kind, string> = {
		comment: 'text-muted-foreground italic',
		tag: 'text-scan font-medium not-italic',
		string: 'text-pass',
		number: 'text-(--shadow)',
		keyword: 'text-rst font-medium',
		verdict: 'text-drop font-semibold',
		builtin: 'text-scan',
		call: 'text-foreground font-medium'
	};

	// The pieces a line at a time: one that spans lines (a block comment) is cut at each.
	const lines = $derived.by(() => {
		const out: Piece[][] = [[]];
		for (const piece of pieces(source.replace(/\n$/, ''))) {
			piece.text.split('\n').forEach((text, i) => {
				if (i > 0) out.push([]);
				if (text) out.at(-1)!.push({ text, kind: piece.kind });
			});
		}
		return out;
	});
	const digits = $derived(String(lines.length).length);
</script>

<pre class="source font-mono text-xs leading-relaxed {klass}" style:--digits={digits}>{#each lines as line, i (i)}<span class="line">{#each line as piece, j (j)}{#if piece.kind}<span class={INK[piece.kind]}>{piece.text}</span>{:else}{piece.text}{/if}{/each}{'\n'}</span>{/each}</pre>

<style>
	.source {
		counter-reset: line;
		white-space: pre;
	}
	.line {
		counter-increment: line;
	}
	/* The number is drawn, not text: a selection copies the policy alone. */
	.line::before {
		content: counter(line);
		display: inline-block;
		width: calc(var(--digits) * 1ch);
		margin-right: 2ch;
		text-align: right;
		color: var(--muted-foreground);
		opacity: 0.6;
		user-select: none;
	}
</style>
