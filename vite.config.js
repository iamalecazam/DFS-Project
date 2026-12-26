import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// worker.js supplies the solver binary itself, so stop HiGHS from bundling a second 4 MB copy.
const oneSolverCopy = () => ({
  name: 'one-solver-copy', enforce: 'pre',
  transform: (code, id) => (id.includes('highs.mjs') ? code.replace('new URL("highs.wasm",import.meta.url).href', '"highs.wasm"') : null),
});

// The build is one self-contained index.html: host it anywhere, or just open the file.
export default defineConfig({
  base: './',
  plugins: [react(), viteSingleFile()],
  worker: { format: 'iife', plugins: () => [oneSolverCopy()] }, // module workers do not start from a file:// page
  optimizeDeps: { include: ['highs'] }, // found late otherwise, which reloads the page mid-build in dev
  build: { chunkSizeWarningLimit: 20000 },
});
