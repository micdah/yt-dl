// The web app imports API schemas for their types only, so zod never reaches its bundle (ADR 0018).
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
const webRoot = join(repoRoot, 'src/web')
// Each import statement up to its module string; the clause is everything before the quote.
const IMPORT = /^import\s([^'"]*)'([^']+)'/gm

function schemaValueImports(source: string): string[] {
  return [...source.matchAll(IMPORT)]
    .filter(
      ([, clause, module]) => module?.includes('shared/schemas/') && !clause?.startsWith('type '),
    )
    .map(([statement]) => statement)
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(path)
    return /\.tsx?$/.test(entry.name) && !/\.spec\.tsx?$/.test(entry.name) ? [path] : []
  })
}

it('imports API schemas in the web app with `import type` only', () => {
  const offenders = sourceFiles(webRoot).flatMap((file) =>
    schemaValueImports(readFileSync(file, 'utf8')).map(
      (statement) => `${relative(repoRoot, file)}: ${statement}`,
    ),
  )
  expect(offenders).toEqual([])
})
