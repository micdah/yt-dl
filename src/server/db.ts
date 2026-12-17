import { DatabaseSync, type PrepareOptions, type StatementSync } from 'node:sqlite'
import type { Logger } from './logging/logger.ts'

// Append only: each entry migrates from user_version N to N + 1.
const MIGRATIONS = [
  `
  CREATE TABLE jobs (
    id TEXT PRIMARY KEY,
    seq INTEGER NOT NULL,
    data TEXT NOT NULL
  );
  CREATE TABLE files (
    name TEXT PRIMARY KEY,
    size INTEGER NOT NULL,
    mtime_ms INTEGER NOT NULL,
    created_ms INTEGER NOT NULL,
    duration_sec REAL,
    source_url TEXT,
    meta_done INTEGER NOT NULL DEFAULT 0,
    thumb TEXT
  );
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  `
  ALTER TABLE files ADD COLUMN media TEXT;
  UPDATE files SET meta_done = 0;
  `,
  // The key becomes the path relative to the download root ("name" or "folder/name", ADR 0009).
  `
  ALTER TABLE files RENAME COLUMN name TO path;
  `,
  `
  CREATE TABLE sign_in_failures (
    video_id TEXT PRIMARY KEY,
    reason TEXT NOT NULL,
    cookies TEXT NOT NULL,
    failed_at TEXT NOT NULL
  );
  `,
]

/** The statement methods that run SQL. */
const RUNS: ReadonlySet<string | symbol> = new Set(['run', 'get', 'all', 'iterate'])

/**
 * Logs every statement once, with its SQL and values filled in (ADR 0016): at debug level with its
 * duration when it succeeds, or as a warning with the error when it fails, which is then rethrown
 * unchanged for the caller to log what it was doing. node:sqlite reports no failures (its
 * sqlite.db.query diagnostics channel carries no error and skips failed prepares), so the database
 * and its statements are wrapped.
 */
function logStatements(db: DatabaseSync, log: Logger): DatabaseSync {
  /** Runs one statement; `sql` is read afterwards, so a statement's bound values are filled in. */
  const logged = <T>(sql: () => string, run: () => T): T => {
    const started = performance.now()
    let result: T
    try {
      result = run()
    } catch (error) {
      log.warn({ err: error, sql: sql() }, `SQL statement failed: ${(error as Error).message}`)
      throw error
    }
    // Filling in the values costs, so only when debug entries are written.
    if (log.isLevelEnabled('debug')) {
      log.debug({ durationMs: Math.round((performance.now() - started) * 1_000) / 1_000 }, sql())
    }
    return result
  }
  // Native methods and getters need the real object as `this`.
  const call = <T extends object>(target: T, key: string | symbol): unknown => {
    const value = Reflect.get(target, key, target)
    return typeof value === 'function' ? value.bind(target) : value
  }
  const statement = (prepared: StatementSync): StatementSync =>
    new Proxy(prepared, {
      get: (target: StatementSync, key: string | symbol): unknown => {
        if (!RUNS.has(key)) return call(target, key)
        const run = call(target, key) as (...args: unknown[]) => unknown
        return (...args: unknown[]): unknown =>
          logged(
            (): string => target.expandedSQL,
            (): unknown => run(...args),
          )
      },
    })
  return new Proxy(db, {
    get: (target: DatabaseSync, key: string | symbol): unknown => {
      if (key === 'prepare') {
        // Preparing runs nothing, so only a failure is logged here.
        return (sql: string, options?: PrepareOptions): StatementSync => {
          try {
            return statement(target.prepare(sql, options))
          } catch (error) {
            log.warn({ err: error, sql }, `SQL statement failed: ${(error as Error).message}`)
            throw error
          }
        }
      }
      if (key === 'exec') {
        return (sql: string): void =>
          logged(
            (): string => sql,
            (): void => target.exec(sql),
          )
      }
      return call(target, key)
    },
  })
}

export function openDatabase(path: string, log: Logger): DatabaseSync {
  const db = logStatements(new DatabaseSync(path), log)
  db.exec('PRAGMA journal_mode = WAL')
  const { user_version: version } = db.prepare('PRAGMA user_version').get() as {
    user_version: number
  }
  for (let next = version; next < MIGRATIONS.length; next += 1) {
    db.exec('BEGIN')
    db.exec(MIGRATIONS[next] ?? '')
    db.exec(`PRAGMA user_version = ${next + 1}`)
    db.exec('COMMIT')
  }
  return db
}

export function readSetting<T>(db: DatabaseSync, key: string): T | null {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined
  return row ? (JSON.parse(row.value) as T) : null
}

export function writeSetting(db: DatabaseSync, key: string, value: unknown): void {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
  ).run(key, JSON.stringify(value))
}
