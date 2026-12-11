// Checks responses against the schemas their routes declare, so the contract can't drift (ADR 0018).
import type { OpenAPIHono } from '@hono/zod-openapi'
import { expect } from 'vitest'
import type { z } from 'zod'
import type { AppEnv } from '../../src/server/http/router.ts'
import { ErrorResponse } from '../../src/shared/schemas/index.ts'

/** Parses `value` with `schema`, failing the test with zod's issues when it doesn't conform. */
export function expectSchema<T extends z.ZodType>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value)
  expect(result.error?.issues ?? [], 'response matches its schema').toEqual([])
  return result.data as z.infer<T>
}

interface DocumentedResponse {
  content?: Record<string, { schema?: unknown }>
}

interface DocumentedRoute {
  method: string
  pattern: RegExp
  responses: Record<string, DocumentedResponse>
}

function documentedRoutes(app: OpenAPIHono<AppEnv>): DocumentedRoute[] {
  return app.openAPIRegistry.definitions.flatMap((definition) =>
    definition.type === 'route'
      ? [
          {
            method: definition.route.method,
            pattern: new RegExp(`^${definition.route.path.replace(/\{[^}]+\}/g, '[^/]+')}$`),
            responses: definition.route.responses as Record<string, DocumentedResponse>,
          },
        ]
      : [],
  )
}

/** The JSON body, decompressed when the app gzipped it (`app.request` doesn't). */
function jsonOf(response: Response): Promise<unknown> {
  const { body } = response.clone()
  const encoding = response.headers.get('content-encoding')
  if (!body || (encoding !== 'gzip' && encoding !== 'deflate')) return response.clone().json()
  return new Response(body.pipeThrough(new DecompressionStream(encoding))).json()
}

/**
 * Wraps `app.request` so that every response from a documented route has a documented status
 * and, for JSON, a body matching that status's schema. Other `/api` JSON must be an error envelope.
 */
export function withResponseChecks<T extends OpenAPIHono<AppEnv>>(app: T): T {
  const routes = documentedRoutes(app)
  const request = app.request.bind(app)
  app.request = (async (...args: Parameters<OpenAPIHono<AppEnv>['request']>) => {
    const response = await request(...args)
    const [input, init] = args
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost')
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toLowerCase()
    const route = routes.find(
      (candidate) =>
        candidate.method === (method === 'head' ? 'get' : method) &&
        candidate.pattern.test(url.pathname),
    )
    const isJson = response.headers.get('content-type')?.startsWith('application/json') ?? false
    if (route) {
      const documented = route.responses[response.status]
      expect(documented, `${method} ${url.pathname} documents ${response.status}`).toBeDefined()
      const schema = documented?.content?.['application/json']?.schema as z.ZodType | undefined
      // HEAD has no body to check; everything else documented as JSON must be JSON.
      if (schema && method !== 'head') {
        expect(isJson, `${method} ${url.pathname} answers JSON for ${response.status}`).toBe(true)
        expectSchema(schema, await jsonOf(response))
      }
    } else if (
      isJson &&
      method !== 'head' &&
      url.pathname.startsWith('/api/') &&
      url.pathname !== '/api/openapi.json'
    ) {
      expectSchema(ErrorResponse, await jsonOf(response))
    }
    return response
  }) as T['request']
  return app
}
