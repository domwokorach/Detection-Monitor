import path from 'node:path'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(__dirname, './src') } },
  server: { host: '0.0.0.0', port: 5173, proxy: { '/api': 'http://localhost:8000' } },
  test: {
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      // Vendored shadcn primitives and test files are not first-party logic.
      exclude: ['src/components/ui/**', 'src/**/*.test.{ts,tsx}'],
      reporter: ['text-summary', 'json-summary', 'lcov'],
      // Ratchet: set just under the measured baseline and raised as component tests are added. Target: 90.
      thresholds: { statements: 6, branches: 4, functions: 3, lines: 6 },
    },
  },
})
