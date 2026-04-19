import { defineConfig } from 'vite'

export default defineConfig({
  server: {
    host: true,
    open: true,
    proxy: {
      '/api': 'http://localhost:8787',
    },
  },
})
