import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FAKE_YTDLP } from '../../../test/support/fakeYtdlp.ts'
import { createTempDirs, type TempDirs } from '../../../test/support/tempDirs.ts'
import { openDatabase } from '../db.ts'
import { YtdlpBinary } from './binary.ts'

let dirs: TempDirs
let bundled: string
let working: string

/** Writes a copy of the fake binary that reports `version`. */
async function fakeBinaryAt(path: string, version: string) {
  await mkdir(join(path, '..'), { recursive: true })
  const source = await readFile(FAKE_YTDLP, 'utf8')
  await writeFile(path, source.replace(/const VERSION = '[^']+'/, `const VERSION = '${version}'`), {
    mode: 0o755,
  })
}

beforeEach(async () => {
  dirs = await createTempDirs()
  bundled = join(dirs.root, 'opt', 'yt-dlp')
  working = join(dirs.config, 'bin', 'yt-dlp')
  await fakeBinaryAt(bundled, '2026.12.06')
})
afterEach(async () => {
  vi.unstubAllEnvs()
  await dirs.cleanup()
})

const create = (db = openDatabase(':memory:')) => new YtdlpBinary({ bundled, working, db })

describe('YtdlpBinary.install', () => {
  it('installs the bundled binary when there is no working copy', async () => {
    const binary = create()
    await binary.install()
    expect(binary.status().version).toBe('2026.12.06')
  })

  it('replaces an older working copy', async () => {
    await fakeBinaryAt(working, '2026.10.21')
    const binary = create()
    await binary.install()
    expect(binary.status().version).toBe('2026.12.06')
  })

  it('keeps a newer working copy', async () => {
    await fakeBinaryAt(working, '2027.01.15')
    const binary = create()
    await binary.install()
    expect(binary.status().version).toBe('2027.01.15')
  })
})

describe('YtdlpBinary.update', () => {
  it('updates the working copy and remembers the result across restarts', async () => {
    const db = openDatabase(':memory:')
    const binary = create(db)
    await binary.install()
    vi.stubEnv('FAKE_YTDLP_UPDATE_TO', '2027.02.01')

    const status = await binary.update()
    expect(status).toMatchObject({
      version: '2027.02.01',
      updating: false,
      lastUpdate: { fromVersion: '2026.12.06', toVersion: '2027.02.01', error: null },
    })

    const restarted = create(db)
    await restarted.install()
    expect(restarted.status().version).toBe('2027.02.01')
    expect(restarted.status().lastUpdate?.toVersion).toBe('2027.02.01')
  })

  it('records a failed update and keeps the current version', async () => {
    const binary = create()
    await binary.install()
    vi.stubEnv('FAKE_YTDLP_UPDATE_TO', 'fail')

    const status = await binary.update()
    expect(status.version).toBe('2026.12.06')
    expect(status.lastUpdate).toMatchObject({
      toVersion: null,
      error: 'ERROR: Unable to check for updates',
    })
  })

  it('refuses a second update while one is running', async () => {
    const binary = create()
    await binary.install()
    const first = binary.update()
    expect(binary.status().updating).toBe(true)
    expect(() => binary.update()).toThrow(expect.objectContaining({ code: 'conflict' }))
    await first
  })

  it('leaves the bundled binary untouched', async () => {
    const binary = create()
    await binary.install()
    vi.stubEnv('FAKE_YTDLP_UPDATE_TO', '2027.02.01')
    await binary.update()
    expect(await readFile(bundled, 'utf8')).toContain("const VERSION = '2026.12.06'")
  })
})
