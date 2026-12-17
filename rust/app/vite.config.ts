// Builds the existing React UI (repo src/, read-only) into rust/app/dist for Tauri.
// Run from the repo root so Tailwind's content globs resolve:
//   node node_modules/vite/bin/vite.js build --config rust/app/vite.config.ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';
import path from 'path';

const repo = path.resolve(__dirname, '../..');

export default defineConfig({
  root: path.resolve(__dirname, 'ui'),
  base: './',
  mode: 'ui',
  plugins: [react()],
  css: {
    postcss: { plugins: [tailwindcss({ config: path.join(repo, 'tailwind.config.js') }), autoprefixer()] }
  },
  resolve: {
    alias: {
      '@': path.join(repo, 'src'),
      '@shared': path.join(repo, 'shared')
    }
  },
  build: {
    outDir: path.resolve(__dirname, 'dist'),
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 4000
  },
  server: { fs: { allow: [repo] } }
});
