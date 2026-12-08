/* Builds static/geo/ipv4.bin: the country each range of IPv4 addresses is
 * registered in, from the five regional registries' own lists of what they
 * have given out. That is where an address is registered, which is usually,
 * and not always, where its machine is.
 *
 *   npm run geo
 *
 * The file is ranges in order: a count, then every range's first address
 * (32 bits each), then every range's country (two letters each; "--" where
 * no registry lists the addresses). The page finds an address by halving.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const REGISTRIES = {
	arin: 'https://ftp.arin.net/pub/stats/arin/delegated-arin-extended-latest',
	ripencc: 'https://ftp.ripe.net/pub/stats/ripencc/delegated-ripencc-extended-latest',
	apnic: 'https://ftp.apnic.net/stats/apnic/delegated-apnic-extended-latest',
	lacnic: 'https://ftp.lacnic.net/pub/stats/lacnic/delegated-lacnic-extended-latest',
	afrinic: 'https://ftp.afrinic.net/pub/stats/afrinic/delegated-afrinic-extended-latest'
};

const number = (address) => address.split('.').reduce((sum, part) => sum * 256 + Number(part), 0);

const given = [];
for (const [registry, url] of Object.entries(REGISTRIES)) {
	// By curl: it is everywhere this is run, and it follows the registries' redirects.
	const text = execFileSync('curl', ['-fsSL', '--retry', '6', '--retry-all-errors', '--retry-delay', '2', '--connect-timeout', '20', url], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
	let lines = 0;
	for (const line of text.split('\n')) {
		const [, country, kind, first, size, , status] = line.split('|');
		if (kind !== 'ipv4' || !/^[A-Z]{2}$/.test(country ?? '') || !['allocated', 'assigned'].includes(status)) continue;
		given.push({ first: number(first), end: number(first) + Number(size), country });
		lines += 1;
	}
	console.log(`${registry}: ${lines} ranges`);
}
given.sort((a, b) => a.first - b.first);

// One after another, with what lies between marked as no one's, and
// neighbours of one country made one range.
const ranges = [];
const put = (first, country) => {
	if (ranges.at(-1)?.country !== country) ranges.push({ first, country });
};
let reached = 0;
for (const { first, end, country } of given) {
	if (first < reached) continue;
	if (first > reached) put(reached, '--');
	put(first, country);
	reached = end;
}
if (reached < 2 ** 32) put(reached, '--');

const bytes = new Uint8Array(4 + ranges.length * 6);
const view = new DataView(bytes.buffer);
view.setUint32(0, ranges.length, true);
ranges.forEach(({ first, country }, i) => {
	view.setUint32(4 + i * 4, first, true);
	bytes[4 + ranges.length * 4 + i * 2] = country.charCodeAt(0);
	bytes[4 + ranges.length * 4 + i * 2 + 1] = country.charCodeAt(1);
});
mkdirSync(new URL('../static/geo/', import.meta.url), { recursive: true });
writeFileSync(new URL('../static/geo/ipv4.bin', import.meta.url), bytes);
console.log(`${ranges.length} ranges, ${bytes.length} bytes`);
