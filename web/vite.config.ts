import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';

// `npm run dev` talks to a firewall's /ctl: the one on this machine, or the
// one PFW_ADDR names.
const firewall = process.env.PFW_ADDR ?? '127.0.0.1:9477';
// The policies in git are served by the machine a deploy wrote them on,
// which PFW_POLICIES names when it is not the firewall.
const policies = process.env.PFW_POLICIES ?? firewall;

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
			adapter: adapter({ pages: 'build', assets: 'build' }),
			output: { bundleStrategy: 'single' },
			paths: { relative: true }
		})
	],
	server: {
		// The census's tap policy is the repository's own file, a directory up.
		fs: { allow: ['..'] },
		// Every control route it mounts, its own and the ones it forwards, and the
		// list of routes the page finds them in.
		proxy: {
			'^/(.+/)?ctl$': { target: `ws://${firewall}`, ws: true },
			'/.well-known/yeet': { target: `http://${firewall}` },
			'/policies': { target: `http://${policies}` }
		}
	}
});
