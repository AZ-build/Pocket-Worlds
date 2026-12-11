import { defineConfig } from 'vite';
// base './' so the build works from any sub-path (GitHub Pages serves at /pocket-worlds/)
export default defineConfig({
  base: './',
  build: { target: 'es2020', chunkSizeWarningLimit: 1200 },
});
