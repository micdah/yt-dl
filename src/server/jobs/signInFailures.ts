// Videos whose download failed because they need sign-in, per cookie jar (ADR 0007).
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { DatabaseSync } from 'node:sqlite'
import { sanitiseId } from '../naming.ts'

export interface SignInFailuresOptions {
  db: DatabaseSync
  cookiesFile: string
}

export class SignInFailures {
  readonly #db: DatabaseSync
  readonly #cookiesFile: string

  constructor(options: SignInFailuresOptions) {
    this.#db = options.db
    this.#cookiesFile = options.cookiesFile
  }

  /**
   * Remembers the failure of a process that ran with the `cookies` jar, dropping failures recorded
   * with another one. A jar replaced since the process started records nothing, as it wasn't tried.
   */
  record(videoId: string, reason: string, cookies: string): boolean {
    if (cookies !== this.fingerprint()) return false
    this.#db.prepare('DELETE FROM sign_in_failures WHERE cookies != ?').run(cookies)
    this.#db
      .prepare(
        `INSERT INTO sign_in_failures (video_id, reason, cookies, failed_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (video_id) DO UPDATE SET
           reason = excluded.reason, cookies = excluded.cookies, failed_at = excluded.failed_at`,
      )
      .run(sanitiseId(videoId), reason, cookies, new Date().toISOString())
    return true
  }

  forget(videoId: string): void {
    this.#db.prepare('DELETE FROM sign_in_failures WHERE video_id = ?').run(sanitiseId(videoId))
  }

  /** Reasons by sanitised video id, for failures recorded with the cookie jar in place now. */
  current(): Map<string, string> {
    const rows = this.#db
      .prepare('SELECT video_id, reason FROM sign_in_failures WHERE cookies = ?')
      .all(this.fingerprint()) as { video_id: string; reason: string }[]
    return new Map(rows.map((row) => [row.video_id, row.reason]))
  }

  /** The cookie jar's identity by content, so touching or copying the same jar back changes nothing. */
  fingerprint(): string {
    let contents: Buffer
    try {
      contents = readFileSync(this.#cookiesFile)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return 'none'
      throw error
    }
    return createHash('sha256').update(contents).digest('hex')
  }
}
