import { readFileSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { serve } from '@hono/node-server'
import { loadConfig } from './config.ts'
import { openDatabase } from './db.ts'
import { createApp } from './http/app.ts'
import { JobManager } from './jobs/manager.ts'
import { SignInFailures } from './jobs/signInFailures.ts'
import { Converter } from './library/converter.ts'
import { Library } from './library/library.ts'
import { createFfmpegMediaTool } from './library/media.ts'
import { createLogger, type LogArea, type Logger } from './logging/logger.ts'
import { appVersion } from './version.ts'
import { YtdlpBinary } from './ytdlp/binary.ts'
import { createYtdlp } from './ytdlp/client.ts'
import { fetchLatestYtdlpVersion } from './ytdlp/latest.ts'

const packageJson = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
) as { version: string }
const version = appVersion(process.env, packageJson.version)

/**
 * Checks the app can write to a directory (creating it), exiting with an actionable message if
 * not. Printed directly: the log directory may be the one that isn't writable.
 */
async function requireWritableDir(dir: string): Promise<void> {
  try {
    await mkdir(dir, { recursive: true })
    // mkdir succeeds on an existing read-only directory, and access() is unreliable on CIFS.
    const probe = join(dir, `.write-check-${process.pid}`)
    await writeFile(probe, '')
    await rm(probe)
  } catch (error) {
    const user = `${process.getuid?.()}:${process.getgid?.()}`
    console.error(
      `${new Date().toISOString()} cannot write to ${dir} (${(error as Error).message}); make it writable by ${user} (PUID:PGID)`,
    )
    process.exit(1)
  }
}

const config = loadConfig()
await requireWritableDir(config.logsDir)
const { logger, recent, newestSeq } = createLogger({
  dir: config.logsDir,
  level: config.development ? 'debug' : 'info',
})
const logFor = (area: LogArea): Logger => logger.child({ area })
const log = logFor('server')
log.info(
  {
    version,
    node: process.version,
    downloads: config.downloadsDir,
    config: config.configDir,
    maxConcurrent: config.maxConcurrent,
    logLevel: logger.level,
    convertToHevc: config.convertToHevc,
  },
  `Starting yt-dl ${version} on Node ${process.version}`,
)

await requireWritableDir(config.thumbsDir)
await rm(config.tmpDir, { recursive: true, force: true })
await requireWritableDir(config.tmpDir)
await requireWritableDir(config.incompleteDir)

const db = openDatabase(config.databaseFile, logFor('db'))
const ytdlpLog = logFor('ytdlp')
const ytdlpBinary = new YtdlpBinary({
  bundled: config.ytdlpBundled,
  working: config.ytdlpWorking,
  db,
  fetchLatestVersion: fetchLatestYtdlpVersion,
  log: ytdlpLog,
})
await ytdlpBinary.install()

const ytdlp = createYtdlp({
  binary: ytdlpBinary.path,
  cookiesFile: config.cookiesFile,
  tmpDir: config.tmpDir,
  log: ytdlpLog,
})
const libraryLog = logFor('library')
const media = createFfmpegMediaTool(libraryLog)
const library = new Library({
  downloadsDir: config.downloadsDir,
  thumbsDir: config.thumbsDir,
  db,
  media,
  onProbed: (): void => converter?.check(),
  log: libraryLog,
})
const converter: Converter | null = config.convertToHevc
  ? new Converter({ library, media, incompleteDir: config.incompleteDir, log: logFor('convert') })
  : null
const signInFailures = new SignInFailures({ db, cookiesFile: config.cookiesFile })
const jobs = new JobManager({
  db,
  ytdlp,
  library,
  signInFailures,
  incompleteDir: config.incompleteDir,
  maxConcurrent: config.maxConcurrent,
  log: logFor('jobs'),
})

// Queued jobs wait for the start-up update, so they don't run on a stale yt-dlp (ADR 0005).
const startupUpdate = ytdlpBinary
  .update()
  .catch((error: Error) => ytdlpLog.error({ err: error }, 'yt-dlp start-up update failed'))
await jobs.start(startupUpdate)
library
  .rescan()
  .catch((error: Error) => libraryLog.error({ err: error }, 'Start-up library scan failed'))
  .then(() => converter?.start())

const app = createApp({
  jobs,
  library,
  ytdlp,
  signInFailures,
  ytdlpBinary,
  webDir: config.webDir,
  log: logFor('http'),
  logs: { source: { dir: config.logsDir, recent, newestSeq }, debug: config.development },
})
const server = serve({ fetch: app.fetch, port: config.port, hostname: '0.0.0.0' }, (info) =>
  log.info(`Listening on :${info.port}`),
)

let stopping = false
async function stop(signal: string): Promise<void> {
  if (stopping) return
  stopping = true
  log.info(`${signal} received, stopping downloads`)
  server.close()
  ytdlpBinary.stop()
  await Promise.all([jobs.shutdown(), converter?.shutdown()])
  db.close()
  log.info('Stopped')
  // pino flushes its transport on exit.
  process.exit(0)
}
process.on('SIGTERM', () => void stop('SIGTERM'))
process.on('SIGINT', () => void stop('SIGINT'))
