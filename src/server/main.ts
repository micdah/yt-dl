import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { serve } from '@hono/node-server'
import { loadConfig } from './config.ts'
import { openDatabase } from './db.ts'
import { createApp } from './http/app.ts'
import { JobManager } from './jobs/manager.ts'
import { Library } from './library/library.ts'
import { createFfmpegMediaTool } from './library/media.ts'
import { YtdlpBinary } from './ytdlp/binary.ts'
import { createYtdlp } from './ytdlp/client.ts'
import { fetchLatestYtdlpVersion } from './ytdlp/latest.ts'

const log = (message: string): void => console.log(`${new Date().toISOString()} ${message}`)

/** Checks the app can write to a directory (creating it), exiting with an actionable message if not. */
async function requireWritableDir(dir: string): Promise<void> {
  try {
    await mkdir(dir, { recursive: true })
    // mkdir succeeds on an existing read-only directory, and access() is unreliable on CIFS.
    const probe = join(dir, `.write-check-${process.pid}`)
    await writeFile(probe, '')
    await rm(probe)
  } catch (error) {
    const user = `${process.getuid?.()}:${process.getgid?.()}`
    log(
      `cannot write to ${dir} (${(error as Error).message}); make it writable by ${user} (PUID:PGID)`,
    )
    process.exit(1)
  }
}

const config = loadConfig()
await requireWritableDir(config.thumbsDir)
await rm(config.tmpDir, { recursive: true, force: true })
await requireWritableDir(config.tmpDir)
await requireWritableDir(config.incompleteDir)

const db = openDatabase(config.databaseFile)
const ytdlpBinary = new YtdlpBinary({
  bundled: config.ytdlpBundled,
  working: config.ytdlpWorking,
  db,
  fetchLatestVersion: fetchLatestYtdlpVersion,
  log,
})
await ytdlpBinary.install()

const ytdlp = createYtdlp({
  binary: ytdlpBinary.path,
  cookiesFile: config.cookiesFile,
  tmpDir: config.tmpDir,
})
const library = new Library({
  downloadsDir: config.downloadsDir,
  thumbsDir: config.thumbsDir,
  db,
  media: createFfmpegMediaTool(),
})
const jobs = new JobManager({
  db,
  ytdlp,
  library,
  incompleteDir: config.incompleteDir,
  maxConcurrent: config.maxConcurrent,
  log,
})

// Queued jobs wait for the start-up update, so they don't run on a stale yt-dlp (ADR 0005).
const startupUpdate = ytdlpBinary.update().catch((error: Error) => log(error.message))
await jobs.start(startupUpdate)
library.rescan().catch((error: Error) => log(`library scan failed: ${error.message}`))

const app = createApp({ jobs, library, ytdlp, ytdlpBinary, webDir: config.webDir, log })
const server = serve({ fetch: app.fetch, port: config.port, hostname: '0.0.0.0' }, (info) =>
  log(`listening on :${info.port}`),
)

let stopping = false
async function stop(signal: string): Promise<void> {
  if (stopping) return
  stopping = true
  log(`${signal} received, stopping downloads`)
  server.close()
  ytdlpBinary.stop()
  await jobs.shutdown()
  db.close()
  process.exit(0)
}
process.on('SIGTERM', () => void stop('SIGTERM'))
process.on('SIGINT', () => void stop('SIGINT'))
