import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type ProxyOptions } from 'vite';

/**
 * Sends a path to the API during development.
 *
 * `changeOrigin` stays off so the API sees the browser's own Host header. Its check that a
 * request comes from our own origin compares the two, and would refuse every change otherwise.
 */
const toApi: ProxyOptions = { target: 'http://localhost:3000', changeOrigin: false, ws: true };

export default defineConfig({
  plugins: [react()],
  resolve: {
    // The source rather than the built files, so a changed schema shows up without a build.
    alias: { '@heron/shared': fileURLToPath(new URL('../shared/src/index.ts', import.meta.url)) },
  },
  server: {
    // With the slash at the end, because /api-keys is a page.
    proxy: { '/api/': toApi, '/health/': toApi },
  },
  build: {
    rolldownOptions: {
      output: {
        // Libraries change far less often than our own code. In a file of their own, browsers
        // can keep them from one release to the next.
        codeSplitting: { groups: [{ name: 'libraries', test: /node_modules/ }] },
      },
    },
  },
});
