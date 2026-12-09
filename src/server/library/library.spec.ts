import { mkdir, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeMedia, UNREADABLE } from '../../../test/support/fakeMedia.ts'
import { createTempDirs, type TempDirs } from '../../../test/support/tempDirs.ts'
import { openDatabase } from '../db.ts'
import { Library } from './library.ts'

let dirs: TempDirs
let media: ReturnType<typeof createFakeMedia>
let library: Library

const SINTEL = 'Blender - Sintel [eRsGyueVLvQ].mp4'
const put = (name: string, content = 'x') => writeFile(join(dirs.downloads, name), content)
const names = async () => (await library.list()).files.map((file) => file.name).sort()
const fileNamed = async (name: string) =>
  (await library.list()).files.find((file) => file.name === name)

beforeEach(async () => {
  dirs = await createTempDirs()
  media = createFakeMedia()
  library = new Library({
    downloadsDir: dirs.downloads,
    thumbsDir: dirs.thumbs,
    db: openDatabase(':memory:'),
    media,
  })
})
afterEach(() => dirs.cleanup())

describe('Library listing', () => {
  it('lists visible media files directly in the download directory', async () => {
    await put(SINTEL)
    await put('song.m4a')
    await put('notes.txt')
    await put('.hidden.mp4')
    await writeFile(join(dirs.incomplete, 'partial.mp4'), 'x')
    await mkdir(join(dirs.downloads, 'folder.mp4'))
    await writeFile(join(dirs.root, 'outside.mp4'), 'x')
    await symlink(join(dirs.root, 'outside.mp4'), join(dirs.downloads, 'link.mp4'))

    expect(await names()).toEqual([SINTEL, 'song.m4a'])
  })

  it('describes files for the client', async () => {
    await put(SINTEL, 'abc')
    const [file] = (await library.list()).files
    expect(file).toMatchObject({
      name: SINTEL,
      baseName: 'Blender - Sintel',
      suffix: ' [eRsGyueVLvQ].mp4',
      kind: 'video',
      size: 3,
      durationSec: null,
      sourceUrl: null,
    })
    expect(file?.thumbnailUrl).toMatch(
      /^api\/library\/Blender%20-%20Sintel%20%5BeRsGyueVLvQ%5D\.mp4\/thumbnail\?v=/,
    )
  })

  it('reconciles changes made outside the app, bumping libraryRev only on change', async () => {
    await put('a.mp4')
    const first = await library.list()
    expect((await library.list()).libraryRev).toBe(first.libraryRev)

    await put('b.mp4')
    await rm(join(dirs.downloads, 'a.mp4'))
    const second = await library.list()
    expect(second.files.map((file) => file.name)).toEqual(['b.mp4'])
    expect(second.libraryRev).toBeGreaterThan(first.libraryRev)

    await utimes(join(dirs.downloads, 'b.mp4'), new Date(), new Date('2020-01-01'))
    expect((await library.list()).libraryRev).toBeGreaterThan(second.libraryRev)
  })
})

describe('Library thumbnails', () => {
  it('generates once, then serves the cached JPEG', async () => {
    await put(SINTEL)
    await library.list()

    const path = await library.thumbnail(SINTEL)
    expect(path).toMatch(/\.jpg$/)
    expect(await library.thumbnail(SINTEL)).toBe(path)
    expect(media.probes).toHaveLength(1)
    expect((await library.list()).files[0]).toMatchObject({
      durationSec: 42,
      sourceUrl: 'https://www.youtube.com/watch?v=tagged',
    })
  })

  it('remembers files without a picture instead of retrying', async () => {
    await put('song.m4a')
    await library.list()
    expect(await library.thumbnail('song.m4a')).toBeNull()
    expect(await library.thumbnail('song.m4a')).toBeNull()
    expect(media.probes).toHaveLength(1)
  })

  it('prunes the thumbnail of a file deleted outside the app', async () => {
    await put(SINTEL)
    await library.list()
    await library.thumbnail(SINTEL)
    await rm(join(dirs.downloads, SINTEL))
    await library.list()
    expect(await readdir(dirs.thumbs)).toEqual([])
  })

  it('refuses names outside the library', async () => {
    expect(await library.thumbnail('../config/yt-dl.db')).toBeNull()
  })
})

describe('Library media details', () => {
  it('probes new files in the background and bumps libraryRev when done', async () => {
    await put(SINTEL)
    const first = await library.list()
    expect(first.files[0]?.media).toBeNull()

    await vi.waitFor(async () => {
      const second = await library.list()
      expect(second.files[0]?.media?.video?.codec).toBe('av1')
      expect(second.libraryRev).toBeGreaterThan(first.libraryRev)
    })
    expect(media.probes).toHaveLength(1)
    expect((await fileNamed(SINTEL))?.durationSec).toBe(42)
  })

  it('reuses the stored probe for the thumbnail', async () => {
    await put(SINTEL)
    await library.list()
    await vi.waitFor(async () => expect((await fileNamed(SINTEL))?.media).not.toBeNull())
    expect(await library.thumbnail(SINTEL)).toMatch(/\.jpg$/)
    expect(media.probes).toHaveLength(1)
  })

  it('remembers an unreadable file instead of probing it again', async () => {
    await put('broken.mp4', UNREADABLE)
    const { libraryRev } = await library.list()
    await vi.waitFor(async () =>
      expect((await library.list()).libraryRev).toBeGreaterThan(libraryRev),
    )
    expect(await library.thumbnail('broken.mp4')).toBeNull()
    await library.list()
    expect((await fileNamed('broken.mp4'))?.media).toBeNull()
    expect(media.probes).toHaveLength(1)
  })

  it('keeps the details across a rename and probes again when the file changes', async () => {
    await put(SINTEL)
    await library.list()
    await vi.waitFor(async () => expect((await fileNamed(SINTEL))?.media).not.toBeNull())

    const renamed = await library.rename(SINTEL, 'Sintel')
    expect(renamed.media?.video?.codec).toBe('av1')

    await put(renamed.name, 'changed')
    expect((await fileNamed(renamed.name))?.media).toBeNull()
    await vi.waitFor(async () => expect((await fileNamed(renamed.name))?.media).not.toBeNull())
    expect(media.probes).toHaveLength(2)
  })

  it('probes the new version of a file that changes while it is being probed', async () => {
    const release = media.hold()
    await put(SINTEL, UNREADABLE)
    await library.list()
    await vi.waitFor(() => expect(media.probes).toHaveLength(1))

    await put(SINTEL, 'the complete download')
    await library.list()
    const thumbnail = library.thumbnail(SINTEL)
    release()

    expect(await thumbnail).toMatch(/\.jpg$/)
    await vi.waitFor(async () => expect((await fileNamed(SINTEL))?.media).not.toBeNull())
  })

  it('serves a thumbnail without waiting for the background backlog', async () => {
    const release = media.hold()
    for (const name of ['a.mp4', 'b.mp4', 'c.mp4']) await put(name)
    await library.list()
    await vi.waitFor(() => expect(media.probes).toHaveLength(2))

    const thumbnail = library.thumbnail('c.mp4')
    await vi.waitFor(() => expect(media.probes).toContain(join(dirs.downloads, 'c.mp4')))
    release()
    expect(await thumbnail).toMatch(/\.jpg$/)
    expect(media.probes).toHaveLength(3)
  })
})

describe('Library mutations', () => {
  async function finalise(baseName: string, videoId = 'eRsGyueVLvQ') {
    const source = join(dirs.incomplete, `${videoId}.mp4`)
    await writeFile(source, 'video')
    return library.finalise({
      sourcePath: source,
      baseName,
      videoId,
      sourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
      durationSec: 888,
    })
  }

  it('finalises under a free name, case-insensitively, keeping source and duration', async () => {
    // A different video whose id differs only by case.
    await put('blender - sintel [ersgyuevlvq].mp4')
    const { fileName: name, skipped } = await finalise('Blender - Sintel')
    expect(skipped).toBe(false)
    expect(name).toBe('Blender - Sintel (2) [eRsGyueVLvQ].mp4')
    const file = (await library.list()).files.find((candidate) => candidate.name === name)
    expect(file).toMatchObject({
      durationSec: 888,
      sourceUrl: 'https://www.youtube.com/watch?v=eRsGyueVLvQ',
    })
  })

  it('probes a finalised download without waiting for a rescan', async () => {
    const { fileName: name } = await finalise('Blender - Sintel')
    await vi.waitFor(() => expect(media.probes).toContain(join(dirs.downloads, name)))
  })

  it('discards a download whose video is already in the library, under any name', async () => {
    await put('My own name (2) [eRsGyueVLvQ].mp4')
    await library.list()
    // The background probe of the existing file bumps the revision on its own.
    await vi.waitFor(async () =>
      expect((await fileNamed('My own name (2) [eRsGyueVLvQ].mp4'))?.media).not.toBeNull(),
    )
    const revBefore = library.rev
    expect(await finalise('Blender - Sintel')).toEqual({
      fileName: 'My own name (2) [eRsGyueVLvQ].mp4',
      skipped: true,
    })
    expect(library.rev).toBe(revBefore)
    expect(await names()).toEqual(['My own name (2) [eRsGyueVLvQ].mp4'])
    expect(await readdir(dirs.incomplete)).toEqual([])
  })

  it('maps video ids to files, case-sensitively, ignoring files without an id', async () => {
    await put(SINTEL)
    await put('Other [ersgyuevlvq].mp4')
    await put('No id here.mp4')
    await put('notes [abc].txt')
    await mkdir(join(dirs.downloads, 'folder [xyz].mp4'))
    expect(await library.existingByVideoId()).toEqual(
      new Map([
        ['eRsGyueVLvQ', SINTEL],
        ['ersgyuevlvq', 'Other [ersgyuevlvq].mp4'],
      ]),
    )
  })

  it('renames, keeping the protected suffix and the cached metadata', async () => {
    await finalise('Blender - Sintel')
    const renamed = await library.rename(SINTEL, '  Sintel: the movie ')
    expect(renamed.name).toBe('Sintel： the movie [eRsGyueVLvQ].mp4')
    expect(renamed.sourceUrl).toBe('https://www.youtube.com/watch?v=eRsGyueVLvQ')
    expect(await readdir(dirs.downloads)).toContain('Sintel： the movie [eRsGyueVLvQ].mp4')
  })

  it('rejects a taken name, an empty name and a missing file', async () => {
    await put(SINTEL)
    await put('Other [eRsGyueVLvQ].mp4')
    await expect(library.rename(SINTEL, 'other')).rejects.toMatchObject({ code: 'conflict' })
    await expect(library.rename(SINTEL, ' .. ')).rejects.toMatchObject({ code: 'invalid_name' })
    await expect(library.rename('nope.mp4', 'x')).rejects.toMatchObject({ code: 'not_found' })
  })

  it('allows a case-only rename', async () => {
    await put(SINTEL)
    const renamed = await library.rename(SINTEL, 'blender - sintel')
    expect(renamed.name).toBe('blender - sintel [eRsGyueVLvQ].mp4')
  })

  it('deletes the file, its row and its thumbnail', async () => {
    await put(SINTEL)
    await library.list()
    await library.thumbnail(SINTEL)
    await library.delete(SINTEL)
    expect(await names()).toEqual([])
    expect(await readdir(dirs.thumbs)).toEqual([])
    await expect(library.delete(SINTEL)).rejects.toMatchObject({ code: 'not_found' })
  })

  it('never prunes a file renamed or finalised while a rescan was pending', async () => {
    await put(SINTEL)
    await library.list()
    const staleScan = library.rescan()
    const renamed = library.rename(SINTEL, 'Sintel')
    const finalised = finalise('Blender - Agent 327', 'mN0zPOpADL4')
    await Promise.all([staleScan, renamed, finalised])

    expect(await names()).toEqual([
      'Blender - Agent 327 [mN0zPOpADL4].mp4',
      'Sintel [eRsGyueVLvQ].mp4',
    ])
  })
})

describe('Library robustness', () => {
  it('shares one generation between concurrent thumbnail requests', async () => {
    await put(SINTEL)
    await library.list()
    const paths = await Promise.all([1, 2, 3].map(() => library.thumbnail(SINTEL)))
    expect(new Set(paths).size).toBe(1)
    expect(media.probes).toHaveLength(1)
  })

  it('reports a failed rescan to the caller without crashing', async () => {
    await rm(dirs.downloads, { recursive: true })
    await expect(library.list()).rejects.toThrow()
    await mkdir(dirs.downloads)
    await put(SINTEL)
    expect(await names()).toEqual([SINTEL])
  })
})
