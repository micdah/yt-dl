import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createTempDirs, type TempDirs } from '../../test/support/tempDirs.ts'
import { openDatabase } from './db.ts'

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

    const db = openDatabase(path)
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
