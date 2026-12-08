/* A policy's source in pieces, each with what it is, for colouring. The
 * language has no reserved words (pfw-core, docs/lang): a keyword is a name
 * where a keyword is expected. So this goes by the names the grammar gives
 * a meaning to, and a name before `(` that is none of them is a call.
 */
export type Piece = { text: string; kind: Kind | null };
export type Kind = 'comment' | 'tag' | 'string' | 'number' | 'keyword' | 'verdict' | 'builtin' | 'call';

const WORDS: Record<string, Kind> = {};
const name = (kind: Kind, words: string) => words.split(' ').forEach((word) => (WORDS[word] = kind));
name('keyword', 'nocase reassemble decode pattern regex knob struct table macro fn filter if else match switch case default break decide return mask ptr let repeat frame at up to for in');
name('verdict', 'pass drop count ban rst');
name('builtin', 'flow src ring payload proto sport dport dst len argv argc lookup kstr scan log u8 u16 u32 u64 be16 be24 be32 be64 varint');

// Comments, strings, chars, numbers, names, then anything else a character at a time.
const TOKEN = /(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|("(?:\\.|[^"\\\n])*"?)|('(?:\\.|[^'\\\n])*'?)|(0[xX][0-9a-fA-F]+|\d+)|([A-Za-z_][A-Za-z0-9_]*)|([\s\S])/g;

// `// @knob port  The port.`: the tag apart from the rest of its comment.
const TAGGED = /^(\/\/\s*)(@[a-z]+)(.*)$/;

export function pieces(source: string): Piece[] {
	const out: Piece[] = [];
	const push = (text: string, kind: Kind | null) => {
		const last = out.at(-1);
		if (last && last.kind === kind) last.text += text;
		else out.push({ text, kind });
	};

	for (const found of source.matchAll(TOKEN)) {
		const [text, comment, string, char, number, word] = found;
		if (comment) {
			const tagged = TAGGED.exec(comment);
			if (!tagged) push(comment, 'comment');
			else {
				out.push({ text: tagged[1], kind: 'comment' }, { text: tagged[2], kind: 'tag' });
				if (tagged[3]) out.push({ text: tagged[3], kind: 'comment' });
			}
		} else if (string || char) push(text, 'string');
		else if (number) push(text, 'number');
		else if (word) {
			const kind = Object.hasOwn(WORDS, word) ? WORDS[word] : null;
			out.push({ text, kind: kind ?? (/^\s*\(/.test(source.slice(found.index + text.length, found.index + text.length + 8)) ? 'call' : null) });
		} else push(text, null);
	}
	return out;
}
