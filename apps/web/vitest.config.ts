import { defineConfig } from 'vitest/config'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      // The tests run the web app.
      '@platform-target/reader': path.resolve(__dirname, 'src/platform/web.reader.ts'),
      '@platform-target': path.resolve(__dirname, 'src/platform/web.ts'),
      '@textstack/shared': path.resolve(__dirname, '../../packages/shared/src/index.ts'),
      // Before the bare name: an alias matches by prefix. The PDF layout, loaded lazily with pdf.js (Phase 5).
    },
  },
  define: { __BUILD_TIME__: JSON.stringify('2026-12-03T14:05:00.000Z') },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test-setup.ts'],
    exclude: ['e2e/**', 'node_modules/**'],
  },
})
