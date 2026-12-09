import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const fromRoot = (path: string) => fileURLToPath(new URL(path, import.meta.url))

/** In `--mode mock`, swaps the HTTP client for the in-memory simulation so the UI runs without a server. */
function mockApi(): Plugin {
  const httpClient = fromRoot('./src/web/data/defaultClient.ts')
  const mockClient = fromRoot('./test/support/mockClient.ts')
  return {
    name: 'mock-api',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
      return resolved?.id === httpClient ? mockClient : null
    },
  }
}

export default defineConfig(({ mode }) => ({
  root: fromRoot('./src/web'),
  // Relative asset URLs, so the built app works under any path prefix (ADR 0004).
  base: './',
  plugins: [react(), ...(mode === 'mock' ? [mockApi()] : [])],
  build: {
    outDir: fromRoot('./dist/web'),
    emptyOutDir: true,
  },
  server: {
    proxy: { '/api': 'http://localhost:8080' },
  },
}))
