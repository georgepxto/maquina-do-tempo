import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

interface ProxyEvents {
  on(
    event: 'proxyReq',
    listener: (
      request: { setHeader(name: string, value: string): void },
      client: { socket: { remoteAddress?: string } },
    ) => void,
  ): void
}

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // Aberto para o celular na mesma rede. Usa o mesmo repasse para a API que está em `server`.
  preview: { host: '0.0.0.0', port: 5173, strictPort: true },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        rewrite: (path) => path.replace(/^\/api/, ''),
        configure: (proxy) => {
          const key = loadEnv(mode, '..', 'CHAVE_').CHAVE_API ?? ''
          ;(proxy as unknown as ProxyEvents).on('proxyReq', (request, { socket }) => {
            // Só este computador ganha a chave. Quem abre pelo celular consulta e pergunta,
            // mas não importa nem apaga.
            if (['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(socket.remoteAddress ?? '')) {
              request.setHeader('X-API-Key', key)
            }
          })
        },
      },
    },
  },
}))
