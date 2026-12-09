import { mkdir, readdir, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createFakeMedia } from '../../../test/support/fakeMedia.ts'
import { createTempDirs, type TempDirs } from '../../../test/support/tempDirs.ts'
import { openDatabase } from '../db.ts'
import { Library } from './library.ts'

let dirs: TempDirs
let media: ReturnType<typeof createFakeMedia>
let library: Library

const SINTEL = 'Blender - Sintel [eRsGyueVLvQ].mp4'
const put = (name: string, content = 'x') => writeFile(join(dirs.downloads, name), content)
const names = async () => (await library.list()).files.map((file) => file.name).sort()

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
      /^\/api\/library\/Blender%20-%20Sintel%20%5BeRsGyueVLvQ%5D\.mp4\/thumbnail\?v=/,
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
    await put('blender - sintel [eRsGyueVLvQ].mp4')
    const name = await finalise('Blender - Sintel')
    expect(name).toBe('Blender - Sintel (2) [eRsGyueVLvQ].mp4')
    const file = (await library.list()).files.find((candidate) => candidate.name === name)
    expect(file).toMatchObject({
      durationSec: 888,
      sourceUrl: 'https://www.youtube.com/watch?v=eRsGyueVLvQ',
    })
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
