import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export interface Config {
  port: number
  maxConcurrent: number
  downloadsDir: string
  incompleteDir: string
  configDir: string
  logsDir: string
  /** Debug logging is on (ADR 0016). */
  development: boolean
  /** Library videos that Apple TV can't direct play are converted (ADR 0017). */
  convertToHevc: boolean
  thumbsDir: string
  tmpDir: string
  databaseFile: string
  cookiesFile: string
  ytdlpBundled: string
  ytdlpWorking: string
  webDir: string
}

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

/** Container paths by default (ADR 0004); the overrides exist for dev and tests (ADR 0002). */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const downloadsDir = env.DOWNLOADS_DIR ?? '/downloads'
  const configDir = env.CONFIG_DIR ?? '/config'
  return {
    port: positiveInt(env.PORT, 8080),
    maxConcurrent: positiveInt(env.MAX_CONCURRENT, 3),
    downloadsDir,
    incompleteDir: join(downloadsDir, '.incomplete'),
    configDir,
    logsDir: join(configDir, 'logs'),
    development: env.NODE_ENV !== 'production',
    convertToHevc: env.CONVERT_TO_HEVC?.trim().toLowerCase() === 'true',
    thumbsDir: join(configDir, 'thumbs'),
    tmpDir: join(configDir, 'tmp'),
    databaseFile: join(configDir, 'yt-dl.db'),
    cookiesFile: join(configDir, 'cookies.txt'),
    ytdlpBundled: env.YTDLP_BUNDLED ?? '/opt/yt-dlp/yt-dlp',
    ytdlpWorking: join(configDir, 'bin', 'yt-dlp'),
    webDir: fileURLToPath(new URL('../../dist/web', import.meta.url)),
  }
}
