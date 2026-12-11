import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'
import { generateOpenApi, OPENAPI_FILE } from '../support/openapi.ts'

it('keeps docs/design/openapi.json in step with the routes (run `npm run openapi`)', async () => {
  expect(await readFile(OPENAPI_FILE, 'utf8')).toBe(generateOpenApi())
})
