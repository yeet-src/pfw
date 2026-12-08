/* The policies there are to choose from: the ones the machine that serves
 * the page has pulled from git, each at the commit its remote is pinned to.
 * A deploy writes them beside the page, as policies/index.json (what
 * `pfw --json ls` says) and policies/src/REMOTE/PATH. A page served without
 * them has none to offer, and a policy is pasted or read from a file.
 */
export type Listed = {
	// REMOTE:PATH@COMMIT, as the firewall will say it.
	name: string;
	meta: { description: string | null; severity: string | null; patches: string | null; cves: string[]; tags: string[]; knobs?: Record<string, string> };
};

class Catalog {
	entries = $state<Listed[]>([]);
	asked = false;

	// Asked once, when a form that offers them first opens.
	async load() {
		if (this.asked) return;
		this.asked = true;
		try {
			const answer = await fetch('policies/index.json');
			if (answer.ok) this.entries = (await answer.json()).entries ?? [];
		} catch {
			// None, then.
		}
	}

	async source({ name }: Listed) {
		const [remote, ...rest] = name.replace(/@[^@/]*$/, '').split(':');
		const answer = await fetch(`policies/src/${remote}/${rest.join(':')}`);
		if (!answer.ok) throw new Error(`${name} could not be read: ${answer.status}`);
		return answer.text();
	}
}

export const catalog = new Catalog();
