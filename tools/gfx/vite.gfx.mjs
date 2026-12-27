// dev server for render runs: no hot reload, so that edits do not disturb a run
// node_modules/.bin/vite --config tools/gfx/vite.gfx.mjs --port 5401 --strictPort
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
export default defineConfig({ root: fileURLToPath(new URL('../..', import.meta.url)), server: { hmr: false } });
