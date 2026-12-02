import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, 'src') },
  },
  server: {
    // Same origin as the page, so the backend's auth cookie works without CORS.
    // src/api calls /api/...; the prefix is stripped before it reaches the Go API.
    proxy: {
      '/api': {
        target: 'http://localhost:1323',
        rewrite: (p) => p.replace(/^\/api/, ''),
      },
    },
  },
})
