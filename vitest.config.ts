import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  define: { __SOURCE_URL__: JSON.stringify('https://example.test/source') },
  test: {
    // Unit specs sit beside their source; everything else test-related lives under test/ (ADR 0012).
    projects: [
      {
        extends: true,
        test: {
          name: 'server',
          environment: 'node',
          include: ['src/server/**/*.spec.ts', 'src/shared/**/*.spec.ts', 'test/**/*.spec.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'web',
          include: ['src/web/**/*.spec.{ts,tsx}'],
          environment: 'jsdom',
          setupFiles: ['./test/support/setupWeb.ts'],
        },
      },
    ],
  },
})
