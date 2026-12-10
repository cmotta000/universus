import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
  },
  // npm test (vitest): testes de componente em jsdom.
  test: {
    environment: 'jsdom',
    // + testes das edge functions que nao dependem do Deno (modulos puros).
    include: ['src/**/*.test.{js,jsx}', 'supabase/functions/**/*.test.ts'],
  },
})
