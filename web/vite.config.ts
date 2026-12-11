import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

// Two pages are built from this one package, with one lib and one set of
// components: the control page (src/routes, into build/), which yeet serves,
// and with PFW_PAGE=webconfig the fleet's page (src/webconfig, into
// build-webconfig/), which `pfw webconfig` serves from Node, since it writes
// files and a yeet service cannot.
const webconfig = process.env.PFW_PAGE === 'webconfig';
const out = webconfig ? 'build-webconfig' : 'build';

// `npm run dev` talks to a firewall's /ctl: the one on this machine, or the
// one PFW_ADDR names.
const firewall = process.env.PFW_ADDR ?? '127.0.0.1:9477';
// The policies in git are served by the machine a deploy wrote them on,
// which PFW_POLICIES names when it is not the firewall.
const policies = process.env.PFW_POLICIES ?? firewall;
// The fleet's page asks a running `pfw webconfig` for the fleet: the one on
// this machine's port 7778, or the one PFW_WEBCONFIG names.
const fleet = process.env.PFW_WEBCONFIG ?? '127.0.0.1:7778';

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// A directory of files and nothing else: the service's static route
			// serves it, and answers a path it does not hold with a 404. So one
			// page, and one script and one stylesheet beside it.
			adapter: adapter({ pages: out, assets: out }),
			// The fleet's page has routes of its own and no static files: what
			// `npm run geo` makes is the control page's. Its generated files go
			// beside the control page's, so the two can be built at once.
			...(webconfig
				? { files: { routes: 'src/webconfig', assets: 'src/webconfig/static' }, outDir: '.svelte-kit-webconfig' }
				: {}),
			output: { bundleStrategy: 'single' },
			paths: { relative: true }
		})
	],
	server: {
		// The census's tap policy is the repository's own file, a directory up.
		fs: { allow: ['..'] },
		// Every control route it mounts, its own and the ones it forwards, and the
		// list of routes the page finds them in.
		proxy: webconfig ? { '/api': { target: `http://${fleet}` } } : {
			'^/(.+/)?ctl$': { target: `ws://${firewall}`, ws: true },
			'/.well-known/yeet': { target: `http://${firewall}` },
			'/policies': { target: `http://${policies}` }
		}
	}
});
