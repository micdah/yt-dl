// Writes docs/design/openapi.json from the routes. Usage: npm run openapi.
import { writeFile } from 'node:fs/promises'
import { generateOpenApi, OPENAPI_FILE } from '../support/openapi.ts'

await writeFile(OPENAPI_FILE, generateOpenApi())
console.log(`Wrote ${OPENAPI_FILE}`)
