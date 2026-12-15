/* A firewall's status, as `pfw --json status` prints it on the machine: the
 * parts of it this page compares with the fleet's files. The whole of it is
 * the control page's to show (web/src/lib/ctl.ts).
 */
export type Knob = { name: string; value: number | string; default: number | string; set: boolean };
export type PolicyInPlace = { name: string; place: string; at: string; knobs: Knob[] };
export type Status = {
	running: boolean;
	interfaces: { name: string; index: number }[];
	/** The ones it should be on and is not, and why. An older pfw says nothing of them. */
	waiting?: { name: string; index: number | null; reason: string }[];
	policies: PolicyInPlace[];
	shadow: boolean;
	/** The fleet the machine is marked as belonging to, where one has deployed to it. */
	fleet?: Owner | null;
};
export type Owner = { id: string; name: string; origin: string; commit: string; by: string; at: string };

/** A policy's name without the commit it was applied at. */
export function splitName(name: string) {
	const at = name.lastIndexOf('@');
	return at < 0 ? { source: name, rev: null } : { source: name.slice(0, at), rev: name.slice(at + 1) };
}
