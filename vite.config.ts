import { defineConfig } from 'vite';

// Vite is pinned to 7: Vite 8's resolver fails on OneDrive folders (reparse points).
export default defineConfig({
  base: './',
  // OneDrive sync touches file metadata, which the watcher takes for edits and reloads the page mid-analysis.
  // After editing code, restart the dev server.
  server: { watch: null },
  // Found only once the worker starts; pre-bundling avoids a page reload mid-analysis.
  optimizeDeps: {
    include: ['meyda', '@tensorflow/tfjs', '@spotify/basic-pitch', '@mediabunny/aac-encoder',
      'essentia.js/dist/essentia-wasm.es.js', 'essentia.js/dist/essentia.js-core.es.js'],
  },
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
});
