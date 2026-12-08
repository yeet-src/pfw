/* Numbers and times as a person reads them: the same spellings `pfw`
 * prints (src/ctl/render/format.js).
 */
const UNITS: [number, string][] = [[1e9, 'B'], [1e6, 'M'], [1e3, 'k']];

// 1234567 -> "1.23M", 4100 -> "4.1k", 312 -> "312"
export function count(value: number | null | undefined) {
	const n = Number(value ?? 0);
	const unit = UNITS.find(([size]) => n >= size);
	if (!unit) return String(Math.round(n * 10) / 10);
	const scaled = n / unit[0];
	return `${Number(scaled.toFixed(scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2))}${unit[1]}`;
}

function scaled(n: number, steps: number, units: string[]) {
	let i = 0;
	while (i < units.length - 1 && n >= steps) {
		n /= steps;
		i++;
	}
	return `${Number(n.toFixed(n >= 100 || i === 0 ? 0 : n >= 10 ? 1 : 2))} ${units[i]}`;
}

export const bytes = (value: number) => scaled(Number(value ?? 0), 1024, ['B', 'KiB', 'MiB', 'GiB', 'TiB']);
export const nanos = (value: number) => scaled(Number(value ?? 0), 1000, ['ns', 'µs', 'ms', 's']);

const SPANS: [number, string][] = [[86_400_000, 'd'], [3_600_000, 'h'], [60_000, 'm'], [1000, 's']];

// The two largest units: "3d 4h", "2h 5m", "41s".
export function duration(ms: number) {
	let rest = Math.max(0, ms);
	const parts: string[] = [];
	for (const [size, unit] of SPANS) {
		const whole = Math.floor(rest / size);
		rest -= whole * size;
		if (whole > 0 || (unit === 's' && parts.length === 0)) parts.push(`${whole}${unit}`);
		if (parts.length === 2) break;
	}
	return parts.join(' ');
}

export const percent = (part: number, whole: number) =>
	whole > 0 ? `${((100 * part) / whole).toFixed(part / whole < 0.1 ? 2 : 1)}%` : '0%';

// `<source>@<rev>`: where a policy came from, and the commit it was read at.
export function splitName(name: string) {
	const at = name.lastIndexOf('@');
	return at < 0 ? { source: name, rev: null } : { source: name.slice(0, at), rev: name.slice(at + 1) };
}
