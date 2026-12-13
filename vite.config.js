import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  root: 'client',
  base: './',                         // relative asset paths for itch.io
  publicDir: 'public',
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2020', chunkSizeWarningLimit: 1500 },
  server: { fs: { allow: [fileURLToPath(new URL('.', import.meta.url))] }, port: 5173 },
});
