import { mkdir, readdir, readFile, rename, rm, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AV1_4K, createFakeMedia, HEVC_4K } from '../../../test/support/fakeMedia.ts'
import { createTempDirs, type TempDirs } from '../../../test/support/tempDirs.ts'
import { openDatabase } from '../db.ts'
import { silentLogger } from '../logging/logger.ts'
import { Converter } from './converter.ts'
import { Library } from './library.ts'
import type { MediaInfo } from './media.ts'

let dirs: TempDirs
let db: DatabaseSync
let media: ReturnType<typeof createFakeMedia>
let library: Library
let converter: Converter

const FIRST = 'One [aaa].mp4'
const SECOND = 'Two [bbb].mp4'
const path = (name: string) => join(dirs.downloads, name)
const content = (name: string) => readFile(path(name), 'utf8')

/** Indexes the files and waits until their details are known, so the converter sees them all. */
async function putUnplayable(...names: string[]) {
  for (const name of names) await writeFile(path(name), AV1_4K)
  await library.rescan()
  await vi.waitFor(() => expect(library.unplayable()).toHaveLength(names.length))
}

/** Waits until a conversion has settled entirely, its work directory included. */
const settled = () => vi.waitFor(async () => expect(await readdir(dirs.incomplete)).toEqual([]))

beforeEach(async () => {
  dirs = await createTempDirs()
  media = createFakeMedia()
  db = openDatabase(':memory:', silentLogger)
  library = new Library({
    log: silentLogger,
    downloadsDir: dirs.downloads,
    thumbsDir: dirs.thumbs,
    db,
    media,
    onProbed: () => converter.check(),
  })
  converter = new Converter({ log: silentLogger, library, media, incompleteDir: dirs.incomplete })
})
afterEach(async () => {
  await converter.shutdown()
  await dirs.cleanup()
})

describe('Converter', () => {
  it('converts one file at a time, newest first, replacing each in place', async () => {
    await putUnplayable(FIRST, SECOND)
    db.prepare('UPDATE files SET created_ms = CASE path WHEN ? THEN 2 ELSE 1 END').run(SECOND)
    expect(media.conversions.all).toHaveLength(0)
    converter.start()

    const newest = await media.conversions.next()
    expect(newest.file).toBe(path(SECOND))
    expect(media.conversions.all).toHaveLength(1)
    await newest.complete()
    const oldest = await media.conversions.next()
    expect(oldest.file).toBe(path(FIRST))
    await oldest.complete()
    await settled()

    expect(await content(FIRST)).toBe(HEVC_4K)
    expect(await content(SECOND)).toBe(HEVC_4K)
    expect(library.unplayable()).toEqual([])
  })

  it('takes a new download without being told', async () => {
    converter.start()
    await putUnplayable(FIRST)
    expect((await media.conversions.next()).file).toBe(path(FIRST))
  })

  it.each([
    ["doesn't direct play", AV1_4K],
    ["can't be read", 'unreadable'],
  ])('keeps the original when the result %s, and moves on without retrying', async (_why, bad) => {
    await putUnplayable(FIRST)
    converter.start()
    await (await media.conversions.next()).complete(bad)
    await settled()
    expect(await content(FIRST)).toBe(AV1_4K)

    converter.check()
    await writeFile(path(SECOND), AV1_4K)
    await library.rescan()
    expect((await media.conversions.next()).file).toBe(path(SECOND))
  })

  it.each<[string, Partial<MediaInfo>]>([
    ['video that ends early behind full-length audio', { videoDurationSec: 20 }],
    ['a video of unknown length', { videoDurationSec: null }],
    ['a shorter file', { durationSec: 20 }],
    ['no cover', { coverStream: null }],
  ])('rejects a result with %s', async (_what, flaw) => {
    media.overrides.set(AV1_4K, { coverStream: 2 })
    media.overrides.set(HEVC_4K, { coverStream: 2, ...flaw })
    await putUnplayable(FIRST)
    converter.start()
    await (await media.conversions.next()).complete()
    await settled()
    expect(await content(FIRST)).toBe(AV1_4K)
  })

  it('rejects a result without audio', async () => {
    await putUnplayable(FIRST)
    const { details } = await media.probe(path(FIRST))
    media.overrides.set(HEVC_4K, {
      details: {
        ...details,
        video: details.video && { ...details.video, codec: 'hevc' },
        audio: null,
      },
    })
    converter.start()
    await (await media.conversions.next()).complete()
    await settled()
    expect(await content(FIRST)).toBe(AV1_4K)
  })

  it('finds a waiting file that was moved outside the app', async () => {
    await putUnplayable(FIRST)
    await mkdir(path('Sorted'))
    await rename(path(FIRST), path(`Sorted/${FIRST}`))
    converter.start()
    expect((await media.conversions.next()).file).toBe(path(`Sorted/${FIRST}`))
  })

  it('converts a waiting file that was changed outside the app as it is now', async () => {
    await putUnplayable(FIRST)
    await utimes(path(FIRST), new Date(1), new Date(1))
    converter.start()
    await (await media.conversions.next()).complete()
    await settled()
    expect(await content(FIRST)).toBe(HEVC_4K)
  })

  it('keeps the original when ffmpeg fails', async () => {
    await putUnplayable(FIRST)
    converter.start()
    ;(await media.conversions.next()).fail('ffmpeg failed: out of memory')
    await settled()
    expect(await content(FIRST)).toBe(AV1_4K)
  })

  it('follows a file that is renamed and moved while it converts', async () => {
    await putUnplayable(FIRST)
    converter.start()
    const conversion = await media.conversions.next()
    await library.rename({ folder: null, name: FIRST }, 'Renamed')
    await library.move({ folder: null, name: 'Renamed [aaa].mp4' }, 'Elsewhere')
    await conversion.complete()
    await settled()
    expect(await content('Elsewhere/Renamed [aaa].mp4')).toBe(HEVC_4K)
    expect(await readdir(dirs.downloads)).toEqual(['.incomplete', 'Elsewhere'])
  })

  it('never brings back a deleted file or overwrites a changed one', async () => {
    await putUnplayable(FIRST, SECOND)
    converter.start()
    const deleted = await media.conversions.next()
    await rm(deleted.file)
    await deleted.complete()

    const changed = await media.conversions.next()
    // Same size, so only the time tells.
    await utimes(changed.file, new Date(1), new Date(1))
    await changed.complete()
    await settled()
    expect(await readdir(dirs.downloads)).toEqual([
      '.incomplete',
      changed.file.slice(dirs.downloads.length + 1),
    ])
    expect(await readFile(changed.file, 'utf8')).toBe(AV1_4K)
  })

  it('stops at once on shutdown, leaving the original, and starts nothing more', async () => {
    await putUnplayable(FIRST, SECOND)
    converter.start()
    const conversion = await media.conversions.next()
    await converter.shutdown()
    expect(conversion.killed).toBe(true)
    expect(await content(FIRST)).toBe(AV1_4K)
    expect(await readdir(dirs.incomplete)).toEqual([])

    converter.start()
    expect(media.conversions.all).toHaveLength(1)
  })
})
