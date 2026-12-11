import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import pino from 'pino'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTempDirs, type TempDirs } from '../../test/support/tempDirs.ts'
import { openDatabase } from './db.ts'
import { silentLogger } from './logging/logger.ts'

let dirs: TempDirs
beforeEach(async () => {
  dirs = await createTempDirs()
})
afterEach(() => dirs.cleanup())

describe('openDatabase', () => {
  it('adds the media column, queues every file for probing and keys rows by path', () => {
    const path = join(dirs.config, 'yt-dl.db')
    const v1 = new DatabaseSync(path)
    v1.exec(`
      CREATE TABLE files (
        name TEXT PRIMARY KEY, size INTEGER NOT NULL, mtime_ms INTEGER NOT NULL,
        created_ms INTEGER NOT NULL, duration_sec REAL, source_url TEXT,
        meta_done INTEGER NOT NULL DEFAULT 0, thumb TEXT
      );
      INSERT INTO files VALUES ('a.mp4', 1, 1, 1, 42, NULL, 1, 'abc.jpg');
      PRAGMA user_version = 1;
    `)
    v1.close()

    const db = openDatabase(path, silentLogger)
    expect(db.prepare('SELECT path, meta_done, media, thumb FROM files').get()).toEqual({
      path: 'a.mp4',
      meta_done: 0,
      media: null,
      thumb: 'abc.jpg',
    })
    expect(db.prepare('PRAGMA user_version').get()).toEqual({ user_version: 3 })
    db.close()
  })
})

describe('SQL statement logging', () => {
  function captured(level: 'debug' | 'info' = 'info') {
    const lines: { level: number; msg: string; sql?: string; durationMs?: number }[] = []
    const log = pino({ level, base: null }, { write: (line) => lines.push(JSON.parse(line)) })
    const db = openDatabase(':memory:', log)
    lines.length = 0 // the migrations
    return { db, lines }
  }

  it('logs a successful statement once, at debug level, with its values and duration', () => {
    const { db, lines } = captured('debug')
    db.exec('BEGIN')
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('a', '1')
    expect([...db.prepare('SELECT key FROM settings').iterate()]).toEqual([{ key: 'a' }])
    db.exec('COMMIT')

    expect(lines.map((line) => [line.level, line.msg])).toEqual([
      [20, 'BEGIN'],
      [20, "INSERT INTO settings (key, value) VALUES ('a', '1')"],
      [20, 'SELECT key FROM settings'],
      [20, 'COMMIT'],
    ])
    expect(typeof lines[1]?.durationMs).toBe('number')
  })

  it('logs a failed statement once, as a warning with its values, and still throws', () => {
    const { db, lines } = captured('debug')
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('a', '1')
    lines.length = 0
    expect(() =>
      db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('a', '2'),
    ).toThrow(/UNIQUE constraint failed: settings.key/)

    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({
      level: 40,
      sql: "INSERT INTO settings (key, value) VALUES ('a', '2')",
      msg: 'SQL statement failed: UNIQUE constraint failed: settings.key',
    })
  })

  it('warns about statements that fail to prepare or execute', () => {
    const { db, lines } = captured()
    expect(() => db.prepare('SELECT * FROM missing')).toThrow(/no such table/)
    expect(() => db.exec('SELEC 1')).toThrow(/syntax error/)
    expect(lines.map((line) => [line.level, line.sql])).toEqual([
      [40, 'SELECT * FROM missing'],
      [40, 'SELEC 1'],
    ])
  })

  it('writes nothing for successful statements without debug, and keeps the database usable', () => {
    const { db, lines } = captured()
    expect(db.prepare('SELECT count(*) AS n FROM jobs').get()).toEqual({ n: 0 })
    expect(db.isOpen).toBe(true)
    expect(lines).toEqual([])
  })
})
