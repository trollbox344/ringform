import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Vite is pinned to 7: Vite 8's resolver fails on OneDrive folders (reparse points).
export default defineConfig({
  base: './',
  // One self-contained index.html: opened by double-click (file://) the browser refuses separate scripts, workers
  // and model files, so everything, the analysis worker and note model included, is inlined.
  plugins: [viteSingleFile()],
  // OneDrive sync touches file metadata, which the watcher takes for edits and reloads the page mid-analysis.
  // After editing code, restart the dev server.
  server: { watch: null },
  // Found only once the worker starts; pre-bundling avoids a page reload mid-analysis.
  optimizeDeps: {
    include: ['meyda', '@tensorflow/tfjs', '@spotify/basic-pitch', '@mediabunny/aac-encoder',
      'essentia.js/dist/essentia-wasm.es.js', 'essentia.js/dist/essentia.js-core.es.js'],
  },
  // Classic (iife) worker: under file:// browsers refuse module workers created from a blob.
  worker: { format: 'iife', rollupOptions: { output: { inlineDynamicImports: true } } },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
});
