import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [preact()],
  base: './',
  publicDir: false,
  build: {
    outDir: resolve(process.cwd(), 'dist'),
    emptyOutDir: false,
    target: 'es2022',
    minify: 'esbuild',
    rollupOptions: {
      input: {
        popup: resolve(process.cwd(), 'popup.html'),
      },
      output: {
        entryFileNames: 'assets/[name].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
});
