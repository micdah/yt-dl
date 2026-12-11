import { DatabaseSync } from 'node:sqlite'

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
  // The key becomes the path relative to the download root ("name" or "folder/name", ADR 0015).
  `
  ALTER TABLE files RENAME COLUMN name TO path;
  `,
]

export function openDatabase(path: string): DatabaseSync {
  const db = new DatabaseSync(path)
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
