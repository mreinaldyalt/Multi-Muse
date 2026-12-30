import { svelte } from '@sveltejs/vite-plugin-svelte'

export default { root: 'web', plugins: [svelte()], build: { target: 'chrome137', assetsInlineLimit: 0, modulePreload: { polyfill: false } } }
