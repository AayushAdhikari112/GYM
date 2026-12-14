import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// The API server (server/) runs on port 4000; the dev server forwards /api to it.
const api = process.env.VITE_API_PROXY || 'http://127.0.0.1:4000'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api': { target: api, changeOrigin: true },
      '/mock-gateway': { target: api, changeOrigin: true },
    },
  },
})
