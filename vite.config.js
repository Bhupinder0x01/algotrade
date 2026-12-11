import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The Express/SQLite API server runs on 4010 (see server/index.js).
// During `pnpm dev` every /api request is forwarded there, so the browser
// only ever talks to http://localhost:3000 and no CORS setup is needed.
const API_PORT = process.env.API_PORT || 4010;

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    open: true,
    proxy: {
      '/api': {
        target: `http://localhost:${API_PORT}`,
        changeOrigin: true,
      },
    },
  },
  build: {
    target: 'es2020',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom'],
          router: ['react-router-dom'],
          redux: ['@reduxjs/toolkit', 'react-redux'],
        },
      },
    },
    chunkSizeWarningLimit: 500,
  },
  preview: {
    port: 4173,
    proxy: {
      '/api': {
        target: `http://localhost:${API_PORT}`,
        changeOrigin: true,
      },
    },
  },
});
