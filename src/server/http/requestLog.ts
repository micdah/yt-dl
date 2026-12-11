// Logs each request's start and end (ADR 0016). Not pino-http: it needs Node's request and response
// objects, which app.request() in tests doesn't have.
import { structuredLogger } from '@hono/structured-logger'
import type { Context, MiddlewareHandler } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { AppError } from '../errors.ts'
import type { Logger } from '../logging/logger.ts'
import type { AppEnv } from './router.ts'

type Level = 'debug' | 'info' | 'warn' | 'error'

/** Polled and streaming routes, logged at debug so they don't drown everything else. */
const QUIET_ROUTES = [/^\/api\/jobs$/, /^\/api\/logs$/, /^\/api\/library\/[^/]+\/(thumbnail|file)$/]

function isQuiet(c: Context): boolean {
  const { method, path } = c.req
  if (!path.startsWith('/api/')) return true // the web app's own files
  return (method === 'GET' || method === 'HEAD') && QUIET_ROUTES.some((route) => route.test(path))
}

function levelFor(c: Context, status: number): Level {
  if (status >= 500) return 'error'
  if (isQuiet(c)) return 'debug'
  return status >= 400 ? 'warn' : 'info'
}

function duration(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`
}

function query(c: Context): string | undefined {
  const search = new URL(c.req.url).search.slice(1)
  if (!search) return undefined
  try {
    return decodeURIComponent(search)
  } catch {
    return search
  }
}

/**
 * Binds each request to `http` child logger with an increasing request number, so its start and
 * end entries (and anything a handler logs through `c.var.logger`) pair up in the viewer.
 */
export function requestLogging(log: Logger): MiddlewareHandler<AppEnv> {
  let requests = 0
  const ended = (c: Context<AppEnv>, ms: number, detail?: string): string => {
    const result = detail ?? c.var.logResult
    return `${c.req.method} ${c.req.path} -> ${c.res.status} in ${duration(ms)}${result ? `: ${result}` : ''}`
  }
  return structuredLogger<AppEnv, Logger>({
    // A server-assigned number, not Hono's requestId, which trusts a client-supplied X-Request-Id.
    createLogger: () => log.child({ req: ++requests }),
    onRequest: (logger: Logger, c: Context<AppEnv>): void => {
      logger[isQuiet(c) ? 'debug' : 'info']({ query: query(c) }, `${c.req.method} ${c.req.path}`)
    },
    onResponse: (logger: Logger, c: Context<AppEnv>, ms: number): void => {
      logger[levelFor(c, c.res.status)](ended(c, ms))
    },
    // Runs after app.onError has shaped the response, so c.res.status is final.
    onError: (logger: Logger, error: Error, c: Context<AppEnv>, ms: number): void => {
      const level = levelFor(c, c.res.status)
      if (error instanceof AppError) {
        logger[level]({ code: error.code }, ended(c, ms, error.message))
      } else if (error instanceof HTTPException && error.status < 500) {
        logger[level](ended(c, ms, error.message))
      } else {
        logger[level]({ err: error }, ended(c, ms, error.message))
      }
    },
  })
}
