// The server's log, for the in-app viewer (ADR 0016).
import { createRoute } from '@hono/zod-openapi'
import { LogsQuery, LogsResponse } from '../../../shared/schemas/index.ts'
import { readLogs } from '../../logging/reader.ts'
import type { AppDependencies } from '../app.ts'
import { createRouter, errorResponses, json } from '../router.ts'

const tags = ['Logs']

// biome-ignore lint/nursery/useExplicitType: hc needs the inferred route type (ADR 0015)
export function logRoutes({ logs }: Pick<AppDependencies, 'logs'>) {
  return createRouter().openapi(
    createRoute({
      method: 'get',
      path: '/logs',
      tags,
      summary: 'Read the server log',
      description:
        'Without a cursor, the newest page. `before` pages back through the rotated files in /config/logs; `after` returns what was written since, for polling. Polled every 2 s while the viewer is open.',
      request: { query: LogsQuery },
      responses: {
        200: { description: 'A page of entries.', content: json(LogsResponse) },
        ...errorResponses('invalid_request'),
      },
    }),
    async (c) => {
      const query = c.req.valid('query')
      const page = logs
        ? await readLogs(logs.source, query)
        : { entries: [], older: null, newer: query.after ?? '0' }
      return c.json({ ...page, debug: logs?.debug ?? false }, 200)
    },
  )
}
