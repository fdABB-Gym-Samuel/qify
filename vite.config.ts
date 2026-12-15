import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { svelteTesting } from '@testing-library/svelte/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},

			// Node server build, deployed as a systemd service.
			adapter: adapter()
		})
	],
	test: {
		projects: [
			{
				extends: true,
				test: {
					name: 'server',
					include: ['src/**/*.test.ts'],
					exclude: ['src/lib/ui/**', 'src/**/*.ui.test.ts']
				}
			},
			{
				// Components run against Svelte's browser build in jsdom.
				extends: true,
				plugins: [svelteTesting()],
				resolve: { conditions: ['browser'] },
				test: {
					name: 'ui',
					// Components, and pages (`*.ui.test.ts` next to the route).
					include: ['src/lib/ui/**/*.test.ts', 'src/**/*.ui.test.ts'],
					environment: 'jsdom'
				}
			}
		]
	}
});
