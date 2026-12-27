import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // Usa o mesmo repasse para a API que está em `server`.
  preview: { host: '127.0.0.1', port: 5173, strictPort: true },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        rewrite: (path) => path.replace(/^\/api/, ''),
        headers: { 'X-API-Key': loadEnv(mode, '..', 'CHAVE_').CHAVE_API ?? '' },
      },
    },
  },
}))
