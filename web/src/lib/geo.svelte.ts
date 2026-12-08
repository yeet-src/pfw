/* The country an address is registered in. The table is geo/ipv4.bin beside
 * the page, made by `npm run geo` from the regional registries' lists (see
 * scripts/geo.mjs for its form); a page built without it names no country.
 * It says where an address is registered, which is usually where its
 * machine is, and not always. Nothing is asked of anyone: the lookup is
 * done here, in the page.
 */
const SPECIAL: [string, number, string][] = [
	['10.0.0.0', 8, 'a private network'],
	['172.16.0.0', 12, 'a private network'],
	['192.168.0.0', 16, 'a private network'],
	['100.64.0.0', 10, 'a tailnet, or a carrier’s NAT'],
	['127.0.0.0', 8, 'this machine'],
	['169.254.0.0', 16, 'the link itself']
];

const number = (address: string) => address.split('.').reduce((sum, part) => sum * 256 + Number(part), 0);
const names = new Intl.DisplayNames(['en'], { type: 'region' });

export type Place = { code: string | null; name: string; flag?: string };

// A country's flag is its two letters, written in the letters flags are made of.
const flagOf = (code: string) => (/^[A-Z]{2}$/.test(code) ? String.fromCodePoint(...[...code].map((letter) => 0x1f1a5 + letter.charCodeAt(0))) : undefined);

class Geo {
	// The table, once it is read: a change here draws the countries.
	#table = $state.raw<{ firsts: Uint32Array; countries: Uint8Array } | null>(null);
	#asked = false;

	async load() {
		if (this.#asked) return;
		this.#asked = true;
		try {
			const answer = await fetch('geo/ipv4.bin');
			if (!answer.ok) return;
			const bytes = await answer.arrayBuffer();
			const count = new DataView(bytes).getUint32(0, true);
			this.#table = { firsts: new Uint32Array(bytes.slice(4, 4 + count * 4)), countries: new Uint8Array(bytes, 4 + count * 4, count * 2) };
		} catch {
			// No table: no countries.
		}
	}

	of(address: string): Place | null {
		if (address.includes(':')) return address === '0:0:0:0:0:0:0:1' ? { code: null, name: 'this machine' } : null;
		const value = number(address);
		for (const [first, bits, name] of SPECIAL) {
			if (Math.floor(value / 2 ** (32 - bits)) === Math.floor(number(first) / 2 ** (32 - bits))) return { code: null, name };
		}
		const table = this.#table;
		if (!table) return null;
		// The last range that begins at or before the address.
		let low = 0;
		let high = table.firsts.length - 1;
		while (low < high) {
			const middle = (low + high + 1) >> 1;
			if (table.firsts[middle] <= value) low = middle;
			else high = middle - 1;
		}
		const code = String.fromCharCode(table.countries[low * 2], table.countries[low * 2 + 1]);
		if (code === '--') return null;
		let name = code;
		try {
			name = names.of(code) ?? code;
		} catch {
			// A code the browser has no name for is shown as it is.
		}
		return { code, name, flag: flagOf(code) };
	}
}

export const geo = new Geo();
