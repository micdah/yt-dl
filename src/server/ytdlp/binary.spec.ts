import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FAKE_YTDLP } from '../../../test/support/fakeYtdlp.ts'
import { createTempDirs, type TempDirs } from '../../../test/support/tempDirs.ts'
import { openDatabase } from '../db.ts'
import { silentLogger } from '../logging/logger.ts'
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

const create = (
  db = openDatabase(':memory:', silentLogger),
  overrides: Partial<ConstructorParameters<typeof YtdlpBinary>[0]> = {},
) =>
  new YtdlpBinary({
    log: silentLogger,
    bundled,
    working,
    db,
    fetchLatestVersion: async () => '2026.12.06',
    ...overrides,
  })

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
    const db = openDatabase(':memory:', silentLogger)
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

describe('YtdlpBinary.freshStatus', () => {
  const HOUR = 60 * 60 * 1000

  /** A binary on 2026.12.06 whose release check answers from `answers` in turn. */
  async function withLatest(...answers: (string | Error)[]) {
    let time = 0
    const fetchLatestVersion = vi.fn(async () => {
      const answer = answers.shift()
      if (answer === undefined) throw new Error('no answer left')
      if (answer instanceof Error) throw answer
      return answer
    })
    const binary = create(openDatabase(':memory:', silentLogger), {
      fetchLatestVersion,
      now: () => time,
    })
    await binary.install()
    const advance = (ms: number) => {
      time += ms
    }
    return { binary, fetchLatestVersion, advance }
  }

  it('reports a newer release', async () => {
    const { binary } = await withLatest('2027.01.15')
    expect(await binary.freshStatus()).toMatchObject({
      version: '2026.12.06',
      latestVersion: '2027.01.15',
      updateAvailable: true,
    })
  })

  it('reports no update when the working copy is the latest release', async () => {
    const { binary } = await withLatest('2026.12.06')
    expect(await binary.freshStatus()).toMatchObject({
      latestVersion: '2026.12.06',
      updateAvailable: false,
    })
  })

  it('reports an unknown latest version when the check fails', async () => {
    const { binary } = await withLatest(new Error('offline'))
    expect(await binary.freshStatus()).toMatchObject({
      latestVersion: null,
      updateAvailable: null,
    })
  })

  it('reuses the answer for 6 hours', async () => {
    const { binary, fetchLatestVersion, advance } = await withLatest('2026.12.06', '2027.01.15')
    await binary.freshStatus()
    advance(6 * HOUR - 1)
    expect((await binary.freshStatus()).updateAvailable).toBe(false)
    advance(1)
    expect((await binary.freshStatus()).updateAvailable).toBe(true)
    expect(fetchLatestVersion).toHaveBeenCalledTimes(2)
  })

  it('retries a failed check after 15 minutes', async () => {
    const { binary, fetchLatestVersion, advance } = await withLatest(
      new Error('offline'),
      '2027.01.15',
    )
    await binary.freshStatus()
    advance(15 * 60 * 1000 - 1)
    expect((await binary.freshStatus()).latestVersion).toBeNull()
    advance(1)
    expect((await binary.freshStatus()).latestVersion).toBe('2027.01.15')
    expect(fetchLatestVersion).toHaveBeenCalledTimes(2)
  })

  it('shares one check between concurrent requests', async () => {
    const { binary, fetchLatestVersion } = await withLatest('2027.01.15')
    await Promise.all([binary.freshStatus(), binary.freshStatus()])
    expect(fetchLatestVersion).toHaveBeenCalledOnce()
  })

  it('skips the check while an update is running', async () => {
    const { binary, fetchLatestVersion } = await withLatest()
    vi.stubEnv('FAKE_YTDLP_UPDATE_TO', '2027.02.01')
    const update = binary.update()
    expect((await binary.freshStatus()).updating).toBe(true)
    await update
    expect(fetchLatestVersion).not.toHaveBeenCalled()
  })

  it('keeps the answer of an update that finishes during a check', async () => {
    let time = 0
    let failCheck: (error: Error) => void = () => {}
    const binary = create(openDatabase(':memory:', silentLogger), {
      now: () => time,
      fetchLatestVersion: () =>
        new Promise<string>((_, reject) => {
          failCheck = reject
        }),
    })
    await binary.install()
    const status = binary.freshStatus()
    time += 1
    vi.stubEnv('FAKE_YTDLP_UPDATE_TO', '2027.02.01')
    await binary.update()
    failCheck(new Error('rate limited'))
    expect(await status).toMatchObject({ latestVersion: '2027.02.01', updateAvailable: false })
  })

  it('takes the latest version from a successful update without checking again', async () => {
    const { binary, fetchLatestVersion } = await withLatest()
    vi.stubEnv('FAKE_YTDLP_UPDATE_TO', '2027.02.01')
    await binary.update()
    expect(await binary.freshStatus()).toMatchObject({
      version: '2027.02.01',
      latestVersion: '2027.02.01',
      updateAvailable: false,
    })
    expect(fetchLatestVersion).not.toHaveBeenCalled()
  })
})
