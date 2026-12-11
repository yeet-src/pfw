/* The address `pfw webconfig` prints ends in a token, after the #. It is
 * kept for the tab and taken out of the address bar, and sent with every
 * request to the server.
 */
const KEPT = 'pfw-webconfig';

export function token() {
	const given = location.hash.slice(1);
	if (given) {
		sessionStorage.setItem(KEPT, given);
		history.replaceState(null, '', location.pathname);
	}
	return given || sessionStorage.getItem(KEPT) || '';
}
