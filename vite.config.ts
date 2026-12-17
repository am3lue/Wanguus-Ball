import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// @mediapipe/tasks-vision ships a sourceMappingURL comment for a .map file that
// is not published in the npm package. Vite's dev loader reads source maps from
// the raw file before `transform` hooks run and logs an ENOENT error on every
// load of the ESM bundle. A pre `load` hook (dev only) serves the bundle
// without the dangling comment, keeping the server log clean without patching
// node_modules.
function stripMissingMediapipeSourcemap(): Plugin {
  return {
    name: 'strip-missing-mediapipe-sourcemap',
    enforce: 'pre',
    apply: 'serve',
    async load(id) {
      const clean = id.split('?')[0].replace(/\\/g, '/');
      if (!clean.endsWith('@mediapipe/tasks-vision/vision_bundle.mjs')) return null;
      // @types/node is intentionally not installed in this project; load the
      // Node builtin dynamically so the config stays type-clean.
      const mod = ['node', 'fs'].join(':');
      const { readFileSync } = (await import(/* @vite-ignore */ mod)) as {
        readFileSync(path: string, encoding: 'utf-8'): string;
      };
      const code = readFileSync(clean, 'utf-8');
      return {
        code: code.replace(/\r?\n?\/\/# sourceMappingURL=[^\r\n]*\s*$/, '\n'),
        map: null,
      };
    },
  };
}

export default defineConfig({
  plugins: [stripMissingMediapipeSourcemap(), react()],
  server: { host: '0.0.0.0', port: 5173 },
  preview: { host: '0.0.0.0', port: 4173 },
  // Serve the MediaPipe ESM build directly in dev (no pre-bundling) so the
  // worker and main thread load the same module. TrackerClient passes an
  // absolute origin URL for the wasm loader (see comment there).
  optimizeDeps: { exclude: ['@mediapipe/tasks-vision'] },
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
});
