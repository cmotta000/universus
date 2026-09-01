import process from 'node:process'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Dentro do container o Vite precisa escutar em 0.0.0.0, senao a
    // porta publicada nao responde no navegador do host.
    host: true,
    watch: {
      // Bind mount do Docker no Windows/macOS nao entrega eventos de
      // filesystem ao container: sem polling, salvar um arquivo nao
      // recarrega a pagina. Fora do Docker fica desligado, porque
      // polling gasta CPU a toa.
      usePolling: process.env.VITE_USE_POLLING === 'true',
      interval: 300,
    },
  },
})
