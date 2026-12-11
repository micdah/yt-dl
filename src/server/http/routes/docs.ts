// The generated OpenAPI document and its interactive viewer (ADR 0018).

import { swaggerUI } from '@hono/swagger-ui'
import type { OpenAPIHono } from '@hono/zod-openapi'
import type { AppEnv } from '../router.ts'

const CONFIG = {
  openapi: '3.1.0',
  info: {
    title: 'yt-dl',
    // The contract's version, not the app's, so the committed document doesn't change on release.
    version: '1',
    description:
      'Cross-cutting conventions (limits, encoding, error codes, the job state machine) are in docs/design/api.md.',
  },
  // Relative to this document, so "Try it out" works under a reverse-proxy path prefix (ADR 0004).
  servers: [{ url: '..' }],
}

export const OPENAPI_PATH = '/api/openapi.json'
// Pinned so a Swagger UI release doesn't change the page.
const SWAGGER_UI_VERSION = '5.36.0'

/** The OpenAPI document for every route registered on `app`. */
export function openApiDocument(
  app: OpenAPIHono<AppEnv>,
): ReturnType<OpenAPIHono<AppEnv>['getOpenAPI31Document']> {
  return app.getOpenAPI31Document(CONFIG)
}

/** Serves the document and Swagger UI (whose assets load from a CDN in the browser). */
export function addDocs(app: OpenAPIHono<AppEnv>): void {
  app.doc31(OPENAPI_PATH, CONFIG)
  app.get(
    '/api/docs',
    swaggerUI({ url: 'openapi.json', title: 'yt-dl API', version: SWAGGER_UI_VERSION }),
  )
}
