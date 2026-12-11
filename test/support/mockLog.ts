// The mock client's server log (ADR 0019): entries kept in memory, paged and filtered like the server.
import type { LogEntry, LogLevel, LogsQuery, LogsResponse } from '../../src/shared/schemas/index.ts'

const RANK: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 }

export interface MockLogExtra {
  req?: number
  err?: LogEntry['err']
  fields?: Record<string, unknown>
}

export class MockLog {
  readonly #now: () => number
  readonly #entries: LogEntry[] = []
  #seq = 0
  #requests = 0

  constructor(now: () => number) {
    this.#now = now
  }

  add(level: LogLevel, area: string, msg: string, extra: MockLogExtra = {}, at = this.#now()) {
    this.#entries.push({
      cursor: String(++this.#seq),
      time: new Date(at).toISOString(),
      level,
      msg,
      area,
      ...(extra.req === undefined ? {} : { req: extra.req }),
      ...(extra.err ? { err: extra.err } : {}),
      fields: extra.fields ?? {},
    })
  }

  /** Logs a call's start and end with one request number, as the server's middleware does. */
  async request<T>(method: string, path: string, run: () => Promise<T>, quiet = false): Promise<T> {
    const req = ++this.#requests
    const started = this.#now()
    this.add(quiet ? 'debug' : 'info', 'http', `${method} ${path}`, { req })
    const ended = (status: number, detail?: string) =>
      `${method} ${path} -> ${status} in ${Math.max(1, this.#now() - started)} ms${detail ? `: ${detail}` : ''}`
    try {
      const result = await run()
      this.add(quiet ? 'debug' : 'info', 'http', ended(200), { req })
      return result
    } catch (error) {
      const {
        status = 500,
        code,
        message,
      } = error as { status?: number; code?: string; message: string }
      this.add(status >= 500 ? 'error' : quiet ? 'debug' : 'warn', 'http', ended(status, message), {
        req,
        fields: code ? { code } : {},
      })
      throw error
    }
  }

  read(query: LogsQuery): LogsResponse {
    const min = RANK[query.minLevel ?? 'info']
    const limit = Number(query.limit ?? 200)
    const matching = this.#entries.filter((entry) => RANK[entry.level] >= min)
    if (query.after !== undefined) {
      const after = Number(query.after)
      const entries = matching.filter((entry) => Number(entry.cursor) > after).slice(0, limit)
      const newer = entries.length === limit ? entries.at(-1)?.cursor : String(this.#seq)
      return {
        entries: structuredClone(entries),
        older: null,
        newer: newer ?? String(this.#seq),
        debug: true,
      }
    }
    const before = query.before === undefined ? Number.POSITIVE_INFINITY : Number(query.before)
    const earlier = matching.filter((entry) => Number(entry.cursor) < before)
    const entries = earlier.slice(-limit)
    return {
      entries: structuredClone(entries),
      older: earlier.length > limit ? (entries[0]?.cursor ?? null) : null,
      newer: String(this.#seq),
      debug: true,
    }
  }

  /** A realistic history: a restart, paired API calls, a warning with stderr and an error. */
  seed() {
    const start = this.#now()
    const at = (secondsAgo: number) => start - secondsAgo * 1000
    this.add(
      'info',
      'server',
      'Starting yt-dl 0.1.0 on Node v26.2.0',
      {
        fields: { config: '/config', downloads: '/downloads', maxConcurrent: 3, logLevel: 'debug' },
      },
      at(3600),
    )
    this.add('info', 'ytdlp', 'Using yt-dlp 2026.12.06 from /config/bin/yt-dlp', {}, at(3600))
    this.add('debug', 'ytdlp', 'Checking GitHub for the latest yt-dlp release', {}, at(3599))
    this.add(
      'info',
      'ytdlp',
      'yt-dlp 2027.01.15 is available (running 2026.12.06)',
      { fields: { latest: '2027.01.15', running: '2026.12.06' } },
      at(3599),
    )
    this.add('info', 'server', 'Listening on :8080', {}, at(3599))
    this.add(
      'info',
      'library',
      'Scanned the library: 14 files, 14 added, 0 removed, 0 changed (1.40 s)',
      { fields: { files: 14, added: 14, removed: 0, changed: 0 } },
      at(3598),
    )
    this.add(
      'warn',
      'library',
      "Couldn't read media details of /downloads/Old clip.avi",
      {
        fields: {
          file: '/downloads/Old clip.avi',
          code: 1,
          stderr: '[avi @ 0x7f4c2c000c80] Could not find codec parameters for stream 0',
        },
      },
      at(3597),
    )
    const req = ++this.#requests
    this.add('info', 'http', 'POST /api/probe', { req }, at(1800))
    this.add(
      'warn',
      'ytdlp',
      "yt-dlp couldn't probe https://www.youtube.com/watch?v=gone0000000: ERROR: [youtube] gone0000000: Video unavailable",
      {
        fields: {
          url: 'https://www.youtube.com/watch?v=gone0000000',
          code: 1,
          stderr:
            'ERROR: [youtube] gone0000000: Video unavailable. This video has been removed by the uploader',
        },
      },
      at(1798),
    )
    this.add(
      'warn',
      'http',
      'POST /api/probe -> 422 in 2110 ms: ERROR: [youtube] gone0000000: Video unavailable',
      { req, fields: { code: 'probe_failed' } },
      at(1798),
    )
    this.add(
      'error',
      'jobs',
      "Job 7b02c1d4 failed: Couldn't move the finished file: EACCES: permission denied",
      {
        fields: { job: '7b02c1d4-9f1e-4c55-a3d4-0e6f2b8c9a10' },
        err: {
          type: 'Error',
          message: "EACCES: permission denied, rename '/downloads/.incomplete/7b02c1d4/media.mp4'",
          stack:
            "Error: EACCES: permission denied, rename '/downloads/.incomplete/7b02c1d4/media.mp4'\n    at async rename (node:internal/fs/promises:782:10)\n    at async Library.finalise (file:///app/src/server/library/library.ts:212:7)",
        },
      },
      at(900),
    )
  }
}
