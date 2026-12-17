import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'vite-plugin-electron';
import renderer from 'vite-plugin-electron-renderer';
import path from 'path';

// `vite --mode ui` serves only the renderer (with a mock API) for browser previews.
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [
    react(),
    ...(mode === 'ui'
      ? []
      : [
          electron([
            {
              // Main-Process entry point of the Electron App.
              entry: 'electron/main.ts',
              vite: {
                resolve: {
                  alias: { '@shared': path.resolve(__dirname, './shared') }
                },
                build: {
                  outDir: 'dist-electron',
                  minify: true,
                  rollupOptions: {
                    // Everything else (catalog JSON, chokidar) is bundled into main.js.
                    // tesseract.js spawns a worker script from its package folder and
                    // sql.js loads its .wasm next to its JS, so both stay on disk.
                    // electron-updater resolves its providers at runtime, so it stays external too.
                    external: ['electron', 'tesseract.js', 'sql.js', 'electron-updater']
                  }
                }
              }
            }
          ]),
          renderer()
        ])
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@shared': path.resolve(__dirname, './shared')
    }
  },
  build: {
    chunkSizeWarningLimit: 800
  },
  server: {
    port: 5173,
    // Build output and native toolchains change constantly; watching them reloads the page in a loop.
    watch: { ignored: ['**/rust/**', '**/release/**', '**/dist/**', '**/dist-electron/**', '**/reports/**', '**/research_notes/**'] }
  }
}));
