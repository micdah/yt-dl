import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, type HookHandler, type Plugin } from 'vite'

const fromRoot = (path: string): string => fileURLToPath(new URL(path, import.meta.url))

/** The repository URL from package.json: the UI's source link (AGPL-3.0 section 13). */
const sourceUrl: string = JSON.parse(readFileSync(fromRoot('./package.json'), 'utf8')).repository
  .url

/** In `--mode mock`, swaps the HTTP client for the in-memory simulation so the UI runs without a server. */
function mockApi(): Plugin {
  const httpClient = fromRoot('./src/web/data/defaultClient.ts')
  const mockClient = fromRoot('./test/support/mockClient.ts')
  return {
    name: 'mock-api',
    enforce: 'pre',
    async resolveId(
      source: string,
      importer: string | undefined,
      options: Parameters<HookHandler<NonNullable<Plugin['resolveId']>>>[2],
    ): Promise<string | null> {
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
  define: { __SOURCE_URL__: JSON.stringify(sourceUrl) },
  build: {
    outDir: fromRoot('./dist/web'),
    emptyOutDir: true,
  },
  server: {
    proxy: { '/api': 'http://localhost:8080' },
  },
}))
