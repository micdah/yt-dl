// The working yt-dlp copy in /config/bin and its updates (ADR 0005).
import { chmod, copyFile, mkdir, rename } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { YtdlpStatus } from '../../shared/schemas/index.ts'
import { readSetting, writeSetting } from '../db.ts'
import { AppError } from '../errors.ts'
import { type Logger, silentLogger } from '../logging/logger.ts'
import { runToCompletion } from '../process.ts'
import { lastErrorLine } from './output.ts'
import { compareVersions, shouldInstallBundled } from './version.ts'

const LAST_UPDATE_KEY = 'ytdlp.lastUpdate'
const UPDATE_TIMEOUT_MS = 60_000
const LATEST_MAX_AGE_MS = 6 * 60 * 60 * 1000
const FAILED_CHECK_RETRY_MS = 15 * 60 * 1000

type LastUpdate = NonNullable<YtdlpStatus['lastUpdate']>

export interface YtdlpBinaryOptions {
  bundled: string
  working: string
  db: DatabaseSync
  /** Returns the newest release, e.g. `fetchLatestYtdlpVersion`. */
  fetchLatestVersion: (signal: AbortSignal) => Promise<string>
  /** The `ytdlp` logger (ADR 0019). */
  log?: Logger
  now?: () => number
}

async function versionOf(binary: string): Promise<string | null> {
  const run = await runToCompletion(binary, ['--version'], { timeoutMs: 15_000 }).catch(() => null)
  return run?.code === 0 ? run.stdout.trim() || null : null
}

export class YtdlpBinary {
  readonly #options: YtdlpBinaryOptions
  #version: string | null = null
  #updating: Promise<void> | null = null
  /** The newest release; `version` is null when the last check failed. */
  #latest: { version: string | null; checkedAt: number } | null = null
  #checking: Promise<void> | null = null
  readonly #abort = new AbortController()

  readonly #log: Logger

  constructor(options: YtdlpBinaryOptions) {
    this.#options = options
    this.#log = options.log ?? silentLogger
  }

  get path(): string {
    return this.#options.working
  }

  /** Installs the bundled binary when the working copy is missing or older. */
  async install(): Promise<void> {
    const { bundled, working } = this.#options
    const bundledVersion = await versionOf(bundled)
    const workingVersion = await versionOf(working)
    if (bundledVersion && shouldInstallBundled(workingVersion, bundledVersion)) {
      await mkdir(dirname(working), { recursive: true })
      const temporary = `${working}.installing`
      await copyFile(bundled, temporary)
      await chmod(temporary, 0o755)
      await rename(temporary, working)
      this.#log.info(
        { from: workingVersion, to: bundledVersion },
        `Installed yt-dlp ${bundledVersion} from the image`,
      )
    }
    this.#version = (await versionOf(working)) ?? workingVersion
    if (this.#version) this.#log.info(`Using yt-dlp ${this.#version} from ${working}`)
    else this.#log.error(`yt-dlp at ${working} doesn't report a version`)
  }

  status(): YtdlpStatus {
    const latestVersion = this.#latest?.version ?? null
    return {
      version: this.#version ?? 'unknown',
      latestVersion,
      updateAvailable:
        latestVersion && this.#version ? compareVersions(latestVersion, this.#version) > 0 : null,
      updating: this.#updating !== null,
      lastUpdate: readSetting<LastUpdate>(this.#options.db, LAST_UPDATE_KEY),
    }
  }

  /** The status, after checking for a newer release if the last check is stale. */
  async freshStatus(): Promise<YtdlpStatus> {
    // A running update brings its own answer, so it needs no separate check.
    if (!this.#updating && this.#latestIsStale()) {
      this.#checking ??= this.#checkLatest().finally(() => {
        this.#checking = null
      })
      await this.#checking
    }
    return this.status()
  }

  /** Runs `yt-dlp -U`; only one update at a time. */
  update(): Promise<YtdlpStatus> {
    if (this.#updating) throw new AppError('conflict', 'An update is already running.')
    this.#updating = this.#runUpdate().finally(() => {
      this.#updating = null
    })
    // Read after the flag above is cleared, so the result says the update has finished.
    return this.#updating.then(() => this.status())
  }

  /** Stops a running update or release check, so it doesn't outlive the server. */
  stop(): void {
    this.#abort.abort()
  }

  async #runUpdate(): Promise<void> {
    const fromVersion = this.#version ?? 'unknown'
    const run = await runToCompletion(this.#options.working, ['-U'], {
      timeoutMs: UPDATE_TIMEOUT_MS,
      signal: this.#abort.signal,
    }).catch((error: Error) => ({ code: null, timedOut: false, stdout: '', stderr: error.message }))
    const ok = run.code === 0
    const toVersion = ok ? await versionOf(this.#options.working) : null
    if (toVersion) {
      this.#version = toVersion
      // `-U` has just checked GitHub itself and installed the newest release it allows.
      this.#latest = { version: toVersion, checkedAt: this.#now() }
    }
    const error = ok
      ? null
      : run.timedOut
        ? 'The update timed out.'
        : (lastErrorLine(run.stderr) ?? (run.stderr || 'yt-dlp could not be updated.'))
    const lastUpdate: LastUpdate = { at: new Date().toISOString(), fromVersion, toVersion, error }
    writeSetting(this.#options.db, LAST_UPDATE_KEY, lastUpdate)
    if (error) {
      this.#log.warn({ stderr: run.stderr.trim() || undefined }, `yt-dlp update failed: ${error}`)
    } else if (toVersion === fromVersion) {
      this.#log.info(`yt-dlp ${toVersion} is up to date`)
    } else {
      this.#log.info(
        { from: fromVersion, to: toVersion },
        `Updated yt-dlp ${fromVersion} -> ${toVersion}`,
      )
    }
  }

  #now(): number {
    return (this.#options.now ?? Date.now)()
  }

  #latestIsStale(): boolean {
    if (!this.#latest) return true
    const maxAge = this.#latest.version ? LATEST_MAX_AGE_MS : FAILED_CHECK_RETRY_MS
    return this.#now() - this.#latest.checkedAt >= maxAge
  }

  async #checkLatest(): Promise<void> {
    const startedAt = this.#now()
    let version: string | null
    this.#log.debug('Checking GitHub for the latest yt-dlp release')
    try {
      version = await this.#options.fetchLatestVersion(this.#abort.signal)
      const newer = this.#version && compareVersions(version, this.#version) > 0
      this.#log[newer ? 'info' : 'debug'](
        { latest: version, running: this.#version },
        newer
          ? `yt-dlp ${version} is available (running ${this.#version})`
          : `Latest yt-dlp release is ${version}`,
      )
    } catch (error) {
      if (!this.#abort.signal.aborted) {
        this.#log.warn({ err: error }, `yt-dlp release check failed: ${(error as Error).message}`)
      }
      version = null
    }
    // An update that finished meanwhile has the newer answer.
    if (this.#latest && this.#latest.checkedAt > startedAt) return
    this.#latest = { version, checkedAt: this.#now() }
  }
}
