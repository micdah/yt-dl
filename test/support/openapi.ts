// The committed OpenAPI document (docs/design/openapi.json), generated from the routes (ADR 0015).
import { fileURLToPath } from 'node:url'
import { type AppDependencies, createApp } from '../../src/server/http/app.ts'
import { openApiDocument } from '../../src/server/http/routes/docs.ts'

export const OPENAPI_FILE = fileURLToPath(
  new URL('../../docs/design/openapi.json', import.meta.url),
)

/** Only the route definitions are read, so the dependencies are never used. */
export function generateOpenApi(): string {
  const app = createApp({} as AppDependencies)
  return `${JSON.stringify(openApiDocument(app), null, 2)}\n`
}
