import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { port: 5199 },
  build: { target: 'chrome140', chunkSizeWarningLimit: 4000 },
});
