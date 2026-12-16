import { defineConfig } from 'vite';

// Proxy only the exact game socket. Keep the browser's Origin unchanged.
const proxy = { '^/pvp$': { target: 'http://127.0.0.1:8787', ws: true } };

export default defineConfig({
  preview: { proxy },
  base: './',
  build: {
    target: 'es2020',
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
        },
      },
    },
  },
  server: {
    proxy,
    host: '0.0.0.0',
    port: 5175,
  },
});
