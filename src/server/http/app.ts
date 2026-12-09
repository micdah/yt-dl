// HTTP routes for docs/design/api.md.
import { serveStatic } from '@hono/node-server/serve-static'
import { type Context, Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { compress } from 'hono/compress'
import type { JobsResponse, ProbeResponse } from '../../shared/api.ts'
import { isHttpUrl } from '../../shared/url.ts'
import { AppError } from '../errors.ts'
import type { JobManager } from '../jobs/manager.ts'
import type { Library } from '../library/library.ts'
import { inferredBaseName, sanitiseId } from '../naming.ts'
import type { YtdlpBinary } from '../ytdlp/binary.ts'
import { ProbeError, type Ytdlp } from '../ytdlp/client.ts'
import { sendFile } from './sendFile.ts'

export interface AppDependencies {
  jobs: JobManager
  library: Library
  ytdlp: Pick<Ytdlp, 'probe'>
  ytdlpBinary: YtdlpBinary
  /** Built SPA; omitted in tests. */
  webDir?: string
  log?: (message: string) => void
}

const MAX_REQUEST_BYTES = 16 * 1024

async function jsonBody(c: Context): Promise<Record<string, unknown>> {
  const body: unknown = await c.req.json().catch(() => null)
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new AppError('invalid_request', 'Expected a JSON object.')
  }
  return body as Record<string, unknown>
}

function stringField(body: Record<string, unknown>, key: string): string {
  const value = body[key]
  if (typeof value !== 'string') throw new AppError('invalid_request', `“${key}” must be text.`)
  return value
}

export function createApp(deps: AppDependencies): Hono {
  const { jobs, library } = deps
  const app = new Hono()

  app.use('/api/*', compress())
  app.use(
    '/api/*',
    bodyLimit({
      maxSize: MAX_REQUEST_BYTES,
      onError: () => {
        throw new AppError('invalid_request', 'The request is too large.')
      },
    }),
  )

  app.get('/api/jobs', (c) => c.json<JobsResponse>({ ...jobs.list(), libraryRev: library.rev }))

  app.post('/api/jobs', async (c) => {
    const body = await jsonBody(c)
    const customName = body.customName === undefined ? undefined : stringField(body, 'customName')
    return c.json(jobs.create({ url: stringField(body, 'url'), customName }), 201)
  })

  app.post('/api/jobs/:id/cancel', (c) => {
    const job = jobs.cancel(c.req.param('id'))
    return job ? c.json(job, 202) : c.body(null, 204)
  })

  app.post('/api/jobs/:id/retry', (c) => c.json(jobs.retry(c.req.param('id'))))

  app.delete('/api/jobs/:id', (c) => {
    jobs.dismiss(c.req.param('id'))
    return c.body(null, 204)
  })

  app.post('/api/probe', async (c) => {
    const url = stringField(await jsonBody(c), 'url').trim()
    if (!isHttpUrl(url))
      throw new AppError('invalid_url', 'Enter a full link starting with https://')
    try {
      const info = await deps.ytdlp.probe(url, c.req.raw.signal)
      return c.json<ProbeResponse>({
        videoId: info.videoId,
        title: info.title,
        uploader: info.uploader ?? info.channel,
        durationSec: info.durationSec,
        thumbnailUrl: info.thumbnailUrl,
        suggestedName: inferredBaseName({ ...info, id: info.videoId }),
        suffix: ` [${sanitiseId(info.videoId)}].mp4`,
      })
    } catch (error) {
      if (error instanceof ProbeError) throw new AppError(error.code, error.message)
      throw error
    }
  })

  app.get('/api/library', async (c) => c.json(await library.list()))

  app.get('/api/library/:name/thumbnail', async (c) => {
    const path = await library.thumbnail(c.req.param('name'))
    if (!path) throw new AppError('not_found', 'No thumbnail.')
    return sendFile(path, {
      cacheControl: 'private, max-age=31536000, immutable',
      head: c.req.method === 'HEAD',
    })
  })

  app.get('/api/library/:name/file', async (c) => {
    const name = c.req.param('name')
    const path = await library.filePath(name)
    if (!path) throw new AppError('not_found', 'File not found.')
    return sendFile(path, {
      rangeHeader: c.req.header('range'),
      downloadAs: c.req.query('download') === '1' ? name : undefined,
      head: c.req.method === 'HEAD',
    })
  })

  app.patch('/api/library/:name', async (c) => {
    const baseName = stringField(await jsonBody(c), 'baseName')
    return c.json(await library.rename(c.req.param('name'), baseName))
  })

  app.delete('/api/library/:name', async (c) => {
    await library.delete(c.req.param('name'))
    return c.body(null, 204)
  })

  app.get('/api/ytdlp', async (c) => c.json(await deps.ytdlpBinary.freshStatus()))
  app.post('/api/ytdlp/update', async (c) => c.json(await deps.ytdlpBinary.update()))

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
    deps.log?.(`unexpected error on ${c.req.method} ${c.req.path}: ${error.stack ?? error}`)
    return c.json({ error: { code: 'internal', message: 'Something went wrong.' } }, 500)
  })

  return app
}
