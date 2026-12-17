// The HTTP app: cross-cutting middleware around one router per domain (ADR 0015).
import { serveStatic } from '@hono/node-server/serve-static'
import type { OpenAPIHono } from '@hono/zod-openapi'
import type { MiddlewareHandler } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { compress } from 'hono/compress'
import { HTTPException } from 'hono/http-exception'
import { AppError } from '../errors.ts'
import type { JobManager } from '../jobs/manager.ts'
import type { SignInFailures } from '../jobs/signInFailures.ts'
import type { Library } from '../library/library.ts'
import type { Logger } from '../logging/logger.ts'
import type { LogSource } from '../logging/reader.ts'
import type { YtdlpBinary } from '../ytdlp/binary.ts'
import type { Ytdlp } from '../ytdlp/client.ts'
import { requestLogging } from './requestLog.ts'
import { type AppEnv, createRouter } from './router.ts'
import { addDocs } from './routes/docs.ts'
import { folderRoutes } from './routes/folders.ts'
import { jobRoutes } from './routes/jobs.ts'
import { libraryRoutes } from './routes/library.ts'
import { logRoutes } from './routes/logs.ts'
import { probeRoutes } from './routes/probe.ts'
import { ytdlpRoutes } from './routes/ytdlp.ts'

export interface AppDependencies {
  jobs: JobManager
  library: Library
  ytdlp: Pick<Ytdlp, 'probe'>
  signInFailures: Pick<SignInFailures, 'current'>
  ytdlpBinary: YtdlpBinary
  /** Built SPA; omitted in tests. */
  webDir?: string
  /** The `http` logger for request entries (ADR 0016). */
  log: Logger
  /** What GET /api/logs reads; omitted in tests that don't read the log. */
  logs?: { source: LogSource; debug: boolean }
}

const MAX_REQUEST_BYTES = 16 * 1024
// A playlist's picked videos: up to MAX_BATCH_JOBS URLs with names (ADR 0010).
const MAX_BATCH_REQUEST_BYTES = 512 * 1024
const BATCH_PATH = '/api/jobs/batch'

/** Every `/api` route, relative to `/api`. Its type drives the web client (`hc`). */
// biome-ignore lint/nursery/useExplicitType: hc needs the inferred route type (ADR 0015)
export function apiRoutes(deps: AppDependencies) {
  return createRouter()
    .route('/', jobRoutes(deps))
    .route('/', probeRoutes(deps))
    .route('/', libraryRoutes(deps))
    .route('/', folderRoutes(deps))
    .route('/', ytdlpRoutes(deps))
    .route('/', logRoutes(deps))
}

export type ApiType = ReturnType<typeof apiRoutes>

export function createApp(deps: AppDependencies): OpenAPIHono<AppEnv> {
  const app = createRouter()

  const limitBody = (maxSize: number): MiddlewareHandler =>
    bodyLimit({
      maxSize,
      onError: () => {
        throw new AppError('invalid_request', 'The request is too large.')
      },
    })
  const smallBody = limitBody(MAX_REQUEST_BYTES)

  app.use(requestLogging(deps.log))
  app.use('/api/*', compress())
  app.use('/api/*', (c, next) => (c.req.path === BATCH_PATH ? next() : smallBody(c, next)))
  app.use(BATCH_PATH, limitBody(MAX_BATCH_REQUEST_BYTES))

  app.route('/api', apiRoutes(deps))
  addDocs(app)

  app.all('/api/*', () => {
    throw new AppError('not_found', 'Unknown endpoint.')
  })

  if (deps.webDir) {
    // Hashed assets never change; index.html is revalidated so an upgrade is picked up at once.
    // Routing is hash-based, so unknown paths are plain 404s rather than the SPA.
    app.use('/*', async (c, next) => {
      if (c.req.path.startsWith('/assets/')) {
        c.header('Cache-Control', 'public, max-age=31536000, immutable')
      } else if (c.req.path === '/' || c.req.path === '/index.html') {
        c.header('Cache-Control', 'no-cache')
      }
      await next()
    })
    app.use('/*', serveStatic({ root: deps.webDir }))
  }

  app.onError((error, c) => {
    if (error instanceof AppError) {
      return c.json({ error: { code: error.code, message: error.message } }, error.status as 400)
    }
    // Hono's validator rejects malformed JSON (400) and a body without a JSON content type (415).
    if (error instanceof HTTPException && error.status < 500) {
      return c.json({ error: { code: 'invalid_request', message: 'Expected a JSON object.' } }, 400)
    }
    return c.json({ error: { code: 'internal', message: 'Something went wrong.' } }, 500)
  })

  return app
}
