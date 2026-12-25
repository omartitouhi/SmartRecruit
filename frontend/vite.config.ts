import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'
import { extensionZip } from './extension-zip.ts'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    // FE-UI-01: src/i18n/jsx-runtime.ts wraps React's to translate the displayed texts.
    plugins: [react({ jsxImportSource: '~i18n' }), extensionZip()],
    resolve: { alias: { '~i18n': fileURLToPath(new URL('./src/i18n', import.meta.url)) } },
    server: {
      // The gateway has no CORS config: the browser talks to Vite, which forwards /api to it.
      proxy: {
        '/api': { target: env.VITE_PROXY_TARGET || 'http://localhost:8080', changeOrigin: true },
      },
    },
    test: {
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      include: ['src/**/*.test.{ts,tsx}'],
      // userEvent typing is slow under coverage on a loaded machine (Docker stack): 5 s default timed out, and too
      // many parallel jsdom workers made keystrokes land out of order in controlled inputs.
      // CI fails under these floors (BE-OPS-12); measured 90/86/87/92 when they were set.
      coverage: { thresholds: { statements: 85, branches: 80, functions: 80, lines: 85 } },
      testTimeout: 30_000,
      maxWorkers: 4,
      // A developer's .env (VITE_USE_MOCKS=true…) must not change what the tests exercise.
      env: { VITE_USE_MOCKS: '', VITE_MOCK_MODULES: '' },
    },
  }
})
