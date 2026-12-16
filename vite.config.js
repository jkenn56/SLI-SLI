import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { resolve } from 'node:path';

const localBackend = process.env.API_PROXY_TARGET || 'http://localhost:5000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  publicDir: false,
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api': localBackend,
      '/assets': localBackend,
      '/favicon.png': localBackend,
      '/veteran-typewriter.ttf': localBackend,
      '/uploads': localBackend,
      '/checkout': localBackend,
      '/admin': localBackend,
      '/last-league-final.mp4': localBackend,
    },
  },
  build: {
    outDir: 'public',
    emptyOutDir: false,
    assetsDir: 'assets',
    rolldownOptions: {
      input: {
        main: resolve(process.cwd(), 'index.html'),
        admin: resolve(process.cwd(), 'admin.html'),
      },
    },
  },
});
