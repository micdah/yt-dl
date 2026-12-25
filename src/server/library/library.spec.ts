import { mkdir, readdir, readFile, rename, rm, symlink, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AV1_4K, createFakeMedia, HEVC_4K, UNREADABLE } from '../../../test/support/fakeMedia.ts'
import { createTempDirs, type TempDirs } from '../../../test/support/tempDirs.ts'
import type { FileRef } from '../../shared/schemas/index.ts'
import { openDatabase } from '../db.ts'
import { silentLogger } from '../logging/logger.ts'
import { Library } from './library.ts'

let dirs: TempDirs
let media: ReturnType<typeof createFakeMedia>
let library: Library

const SINTEL = 'Blender - Sintel [eRsGyueVLvQ].mp4'
const put = (name: string, content = 'x') => writeFile(join(dirs.downloads, name), content)
const root = (name: string): FileRef => ({ folder: null, name })
const names = async () => (await library.list()).files.map((file) => file.name).sort()
const fileNamed = async (name: string) =>
  (await library.list()).files.find((file) => file.name === name)

beforeEach(async () => {
  dirs = await createTempDirs()
  media = createFakeMedia()
  library = new Library({
    log: silentLogger,
    downloadsDir: dirs.downloads,
    thumbsDir: dirs.thumbs,
    db: openDatabase(':memory:', silentLogger),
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

    const path = await library.thumbnail(root(SINTEL))
    expect(path).toMatch(/\.jpg$/)
    expect(await library.thumbnail(root(SINTEL))).toBe(path)
    expect(media.probes).toHaveLength(1)
    expect((await library.list()).files[0]).toMatchObject({
      durationSec: 42,
      sourceUrl: 'https://www.youtube.com/watch?v=tagged',
    })
  })

  it('remembers files without a picture instead of retrying', async () => {
    await put('song.m4a')
    await library.list()
    expect(await library.thumbnail(root('song.m4a'))).toBeNull()
    expect(await library.thumbnail(root('song.m4a'))).toBeNull()
    expect(media.probes).toHaveLength(1)
  })

  it('prunes the thumbnail of a file deleted outside the app', async () => {
    await put(SINTEL)
    await library.list()
    await library.thumbnail(root(SINTEL))
    await rm(join(dirs.downloads, SINTEL))
    await library.list()
    expect(await readdir(dirs.thumbs)).toEqual([])
  })

  it('refuses names outside the library', async () => {
    expect(await library.thumbnail(root('../config/yt-dl.db'))).toBeNull()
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
    expect(await library.thumbnail(root(SINTEL))).toMatch(/\.jpg$/)
    expect(media.probes).toHaveLength(1)
  })

  it('remembers an unreadable file instead of probing it again', async () => {
    await put('broken.mp4', UNREADABLE)
    const { libraryRev } = await library.list()
    await vi.waitFor(async () =>
      expect((await library.list()).libraryRev).toBeGreaterThan(libraryRev),
    )
    expect(await library.thumbnail(root('broken.mp4'))).toBeNull()
    await library.list()
    expect((await fileNamed('broken.mp4'))?.media).toBeNull()
    expect(media.probes).toHaveLength(1)
  })

  it('keeps the details across a rename and probes again when the file changes', async () => {
    await put(SINTEL)
    await library.list()
    await vi.waitFor(async () => expect((await fileNamed(SINTEL))?.media).not.toBeNull())

    const renamed = await library.rename(root(SINTEL), 'Sintel')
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
    const thumbnail = library.thumbnail(root(SINTEL))
    release()

    expect(await thumbnail).toMatch(/\.jpg$/)
    await vi.waitFor(async () => expect((await fileNamed(SINTEL))?.media).not.toBeNull())
  })

  it('serves a thumbnail without waiting for the background backlog', async () => {
    const release = media.hold()
    for (const name of ['a.mp4', 'b.mp4', 'c.mp4']) await put(name)
    await library.list()
    await vi.waitFor(() => expect(media.probes).toHaveLength(2))

    const thumbnail = library.thumbnail(root('c.mp4'))
    await vi.waitFor(() => expect(media.probes).toContain(join(dirs.downloads, 'c.mp4')))
    release()
    expect(await thumbnail).toMatch(/\.jpg$/)
    expect(media.probes).toHaveLength(3)
  })
})

describe('Library mutations', () => {
  async function finalise(baseName: string, videoId = 'eRsGyueVLvQ', folder: string | null = null) {
    const source = join(dirs.incomplete, `${videoId}.mp4`)
    await writeFile(source, 'video')
    return library.finalise({
      sourcePath: source,
      baseName,
      videoId,
      folder,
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
      folder: null,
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
        ['eRsGyueVLvQ', root(SINTEL)],
        ['ersgyuevlvq', root('Other [ersgyuevlvq].mp4')],
      ]),
    )
  })

  it('renames, keeping the protected suffix and the cached metadata', async () => {
    await finalise('Blender - Sintel')
    const renamed = await library.rename(root(SINTEL), '  Sintel: the movie ')
    expect(renamed.name).toBe('Sintel： the movie [eRsGyueVLvQ].mp4')
    expect(renamed.sourceUrl).toBe('https://www.youtube.com/watch?v=eRsGyueVLvQ')
    expect(await readdir(dirs.downloads)).toContain('Sintel： the movie [eRsGyueVLvQ].mp4')
  })

  it('rejects a taken name, an empty name and a missing file', async () => {
    await put(SINTEL)
    await put('Other [eRsGyueVLvQ].mp4')
    await expect(library.rename(root(SINTEL), 'other')).rejects.toMatchObject({ code: 'conflict' })
    await expect(library.rename(root(SINTEL), ' .. ')).rejects.toMatchObject({
      code: 'invalid_name',
    })
    await expect(library.rename(root('nope.mp4'), 'x')).rejects.toMatchObject({ code: 'not_found' })
  })

  it('allows a case-only rename', async () => {
    await put(SINTEL)
    const renamed = await library.rename(root(SINTEL), 'blender - sintel')
    expect(renamed.name).toBe('blender - sintel [eRsGyueVLvQ].mp4')
  })

  it('deletes the file, its row and its thumbnail', async () => {
    await put(SINTEL)
    await library.list()
    await library.thumbnail(root(SINTEL))
    await library.delete(root(SINTEL))
    expect(await names()).toEqual([])
    expect(await readdir(dirs.thumbs)).toEqual([])
    await expect(library.delete(root(SINTEL))).rejects.toMatchObject({ code: 'not_found' })
  })

  it('never prunes a file renamed or finalised while a rescan was pending', async () => {
    await put(SINTEL)
    await library.list()
    const staleScan = library.rescan()
    const renamed = library.rename(root(SINTEL), 'Sintel')
    const finalised = finalise('Blender - Agent 327', 'mN0zPOpADL4')
    await Promise.all([staleScan, renamed, finalised])

    expect(await names()).toEqual([
      'Blender - Agent 327 [mN0zPOpADL4].mp4',
      'Sintel [eRsGyueVLvQ].mp4',
    ])
  })
})

describe('Library replacing an unplayable video', () => {
  const converted = () => join(dirs.incomplete, 'converted.mp4')
  const unplayable = async () => {
    await library.list()
    await vi.waitFor(() => expect(library.unplayable()).toHaveLength(1))
    const [file] = library.unplayable()
    if (!file) throw new Error('nothing to replace')
    return file
  }

  beforeEach(() => writeFile(converted(), HEVC_4K))

  it('lists only mp4 files with an id and a source link, never playable ones', async () => {
    await put(SINTEL, AV1_4K)
    await put('No id.mp4', AV1_4K)
    await put('Other container [abc].mkv', AV1_4K)
    await put('Plays [def].mp4', HEVC_4K)
    await library.list()
    await vi.waitFor(() => expect(media.probes).toHaveLength(4))
    expect((await unplayable()).ref).toEqual(root(SINTEL))
  })

  it('keeps the added date, source link and duration, and reads the details again', async () => {
    await put(SINTEL, AV1_4K)
    const original = await unplayable()
    const before = await fileNamed(SINTEL)
    const oldThumbnail = await library.thumbnail(root(SINTEL))
    expect(await library.replace(original, converted())).toEqual(root(SINTEL))

    await vi.waitFor(async () =>
      expect((await fileNamed(SINTEL))?.media?.video?.codec).toBe('hevc'),
    )
    const { createdAt, sourceUrl, durationSec } = before ?? {}
    expect(await fileNamed(SINTEL)).toMatchObject({ createdAt, sourceUrl, durationSec })
    expect(oldThumbnail).not.toBeNull()
    expect(await library.thumbnail(root(SINTEL))).not.toBe(oldThumbnail)
    expect(await readdir(dirs.incomplete)).toEqual([])
  })

  it('puts the original back when the share fails halfway', async () => {
    await put(SINTEL, AV1_4K)
    const original = await unplayable()
    // The original steps aside, then the new file can't move in: its name is a dead end by then.
    const vanishing = join(dirs.root, 'vanishing.mp4')
    await symlink(join(dirs.downloads, SINTEL), vanishing)
    await expect(library.replace(original, vanishing)).rejects.toThrow()
    expect(await readFile(join(dirs.downloads, SINTEL), 'utf8')).toBe(AV1_4K)
    expect(await readdir(dirs.downloads)).toEqual(['.incomplete', SINTEL])
    expect(library.unplayable()).toHaveLength(1)
  })

  describe('interrupted', () => {
    /** An original set aside for a replacement of HEVC_4K's size. */
    const setAside = async (folder: string, name: string) => {
      const dir = join(dirs.downloads, '.replaced', String(HEVC_4K.length), folder)
      await mkdir(dir, { recursive: true })
      await writeFile(join(dir, name), AV1_4K)
    }
    const visible = async () =>
      (await readdir(dirs.downloads)).filter((name) => name !== '.incomplete')

    it('restores an original without a replacement, into its folder', async () => {
      await setAside('Blender', SINTEL)
      const { files } = await library.list()
      expect(files.map(({ folder, name }) => ({ folder, name }))).toEqual([
        { folder: 'Blender', name: SINTEL },
      ])
      expect(await visible()).toEqual(['Blender'])
    })

    it('restores an original over an incomplete replacement', async () => {
      await setAside('', SINTEL)
      await put(SINTEL, 'hevc')
      await library.list()
      expect(await readFile(join(dirs.downloads, SINTEL), 'utf8')).toBe(AV1_4K)
      expect(await visible()).toEqual([SINTEL])
    })

    it('restores an original when only another file carries its tag', async () => {
      await setAside('', 'Movie A [1080p].mp4')
      await put('Movie B [1080p].mp4', HEVC_4K)
      expect(await names()).toEqual(['Movie A [1080p].mp4', 'Movie B [1080p].mp4'])
    })

    it('removes an original whose replacement is in place, before a delete can bring it back', async () => {
      await setAside('', SINTEL)
      await put(SINTEL, HEVC_4K)
      await library.delete(root(SINTEL))
      expect(await visible()).toEqual([])
      expect(await names()).toEqual([])
    })

    it('leaves files that are no media alone', async () => {
      await setAside('', 'Thumbs.db')
      expect(await names()).toEqual([])
      expect(await visible()).toEqual(['.replaced'])
    })
  })

  it('refuses to replace a file that changed since', async () => {
    await put(SINTEL, AV1_4K)
    const original = await unplayable()
    await put(SINTEL, 'something else')
    expect(await library.replace(original, converted())).toBeNull()
    expect(await readFile(join(dirs.downloads, SINTEL), 'utf8')).toBe('something else')
  })
})

describe('Library robustness', () => {
  it('shares one generation between concurrent thumbnail requests', async () => {
    await put(SINTEL)
    await library.list()
    const paths = await Promise.all([1, 2, 3].map(() => library.thumbnail(root(SINTEL))))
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

describe('Library folders', () => {
  const putIn = async (folder: string, name: string, content = 'x') => {
    await mkdir(join(dirs.downloads, folder), { recursive: true })
    await writeFile(join(dirs.downloads, folder, name), content)
  }
  const inFolder = (folder: string | null, name: string): FileRef => ({ folder, name })
  const refs = async () =>
    (await library.list()).files
      .map((file) => `${file.folder ?? '-'}/${file.name}`)
      .sort((a, b) => a.localeCompare(b))
  const folderList = async () =>
    (await library.folders()).sort((a, b) => a.name.localeCompare(b.name))

  async function finaliseInto(folder: string | null, videoId = 'eRsGyueVLvQ') {
    const source = join(dirs.incomplete, `${videoId}.mp4`)
    await writeFile(source, 'video')
    return library.finalise({
      sourcePath: source,
      baseName: 'Blender - Sintel',
      videoId,
      folder,
      sourceUrl: null,
      durationSec: null,
    })
  }

  it('lists one level of folders, ignoring deeper, hidden and symlinked ones', async () => {
    await put('root.mp4')
    await putIn('Blender', SINTEL)
    await putIn('Blender/Extras', 'deeper.mp4')
    await putIn('.hidden', 'secret.mp4')
    await mkdir(join(dirs.downloads, 'Empty'))
    await putIn('../outside-folder', 'outside.mp4')
    await symlink(join(dirs.root, 'outside-folder'), join(dirs.downloads, 'Linked'))

    expect(await refs()).toEqual([`-/root.mp4`, `Blender/${SINTEL}`])
    expect(await folderList()).toEqual([
      { name: 'Blender', empty: false },
      { name: 'Empty', empty: true },
    ])
  })

  it('describes a file in a folder, with the folder in its thumbnail URL', async () => {
    await putIn('Blender Studio', SINTEL)
    const [file] = (await library.list()).files
    expect(file).toMatchObject({ folder: 'Blender Studio', name: SINTEL })
    expect(file?.thumbnailUrl).toMatch(/\/thumbnail\?folder=Blender%20Studio&v=/)
    expect(await library.thumbnail(inFolder('Blender Studio', SINTEL))).toMatch(/\.jpg$/)
  })

  it('finds a video already in the library in any folder', async () => {
    await putIn('Blender', SINTEL)
    expect(await library.existingByVideoId()).toEqual(
      new Map([['eRsGyueVLvQ', inFolder('Blender', SINTEL)]]),
    )
  })

  it('finalises into a new folder, or an existing one that differs only by case', async () => {
    expect(await finaliseInto('Blender')).toEqual({
      folder: 'Blender',
      fileName: SINTEL,
      skipped: false,
    })
    await mkdir(join(dirs.downloads, 'Blender Studio'))
    expect(await finaliseInto('blender studio', 'mN0zPOpADL4')).toMatchObject({
      folder: 'Blender Studio',
      skipped: false,
    })
    expect(await readdir(dirs.downloads)).toEqual(
      expect.arrayContaining(['Blender', 'Blender Studio']),
    )
  })

  it('skips a download whose video is in another folder, without making the target', async () => {
    await putIn('Blender', SINTEL)
    expect(await finaliseInto('Elsewhere')).toEqual({
      folder: 'Blender',
      fileName: SINTEL,
      skipped: true,
    })
    expect(await readdir(dirs.downloads)).not.toContain('Elsewhere')
  })

  it('fails to finalise into a folder name taken by a file', async () => {
    await put('Blender')
    await expect(finaliseInto('Blender')).rejects.toMatchObject({ code: 'conflict' })
  })

  it('scopes name collisions to the file’s own folder', async () => {
    await putIn('Clips', 'clip.mp4')
    await put('other.mp4')
    expect(await library.rename(root('other.mp4'), 'clip')).toMatchObject({
      folder: null,
      name: 'clip.mp4',
    })
  })

  it('moves a file, keeping its metadata and thumbnail', async () => {
    await put(SINTEL)
    await library.list()
    await vi.waitFor(async () => expect((await fileNamed(SINTEL))?.media).not.toBeNull())
    await library.thumbnail(root(SINTEL))

    const moved = await library.move(root(SINTEL), 'Blender')
    expect(moved).toMatchObject({ folder: 'Blender', name: SINTEL })
    expect(moved.media?.video?.codec).toBe('av1')
    expect(await readdir(join(dirs.downloads, 'Blender'))).toEqual([SINTEL])
    expect(await library.thumbnail(inFolder('Blender', SINTEL))).toMatch(/\.jpg$/)
    expect(await readdir(dirs.thumbs)).toHaveLength(1)
    expect(media.probes).toHaveLength(1)
    expect(await refs()).toEqual([`Blender/${SINTEL}`])
  })

  it('moves into an existing folder by any case, and back to the root', async () => {
    await mkdir(join(dirs.downloads, 'Blender'))
    await put(SINTEL)
    expect(await library.move(root(SINTEL), 'BLENDER')).toMatchObject({ folder: 'Blender' })
    expect(await library.move(inFolder('Blender', SINTEL), null)).toMatchObject({ folder: null })
    expect(await refs()).toEqual([`-/${SINTEL}`])
  })

  it('rejects a move onto a taken name, into a file, or with an empty folder name', async () => {
    await putIn('Blender', 'clip.mp4')
    await put('clip.mp4')
    await put('Notes')
    await expect(library.move(root('clip.mp4'), 'Blender')).rejects.toMatchObject({
      code: 'conflict',
    })
    await expect(library.move(root('clip.mp4'), 'notes')).rejects.toMatchObject({
      code: 'conflict',
    })
    await expect(library.move(root('clip.mp4'), ' .. ')).rejects.toMatchObject({
      code: 'invalid_name',
    })
    await expect(library.move(root('missing.mp4'), null)).rejects.toMatchObject({
      code: 'not_found',
    })
  })

  it('creates, renames and deletes folders, bumping libraryRev each time', async () => {
    let rev = library.rev
    const bumped = () => {
      expect(library.rev).toBeGreaterThan(rev)
      rev = library.rev
    }
    expect(await library.createFolder(' Music: live ')).toEqual({
      name: 'Music： live',
      empty: true,
    })
    bumped()
    await expect(library.createFolder('music： LIVE')).rejects.toMatchObject({ code: 'conflict' })
    await expect(library.createFolder('...')).rejects.toMatchObject({ code: 'invalid_name' })

    expect(await library.renameFolder('Music： live', 'Songs')).toEqual({
      name: 'Songs',
      empty: true,
    })
    bumped()
    await library.deleteFolder('Songs')
    bumped()
    expect(await library.folders()).toEqual([])
  })

  it('renames a folder by letter case only, moving its files’ rows along', async () => {
    await putIn('blender', SINTEL)
    await library.list()
    await library.thumbnail(inFolder('blender', SINTEL))

    expect(await library.renameFolder('blender', 'Blender')).toEqual({
      name: 'Blender',
      empty: false,
    })
    expect(await readdir(dirs.downloads)).toContain('Blender')
    expect(await refs()).toEqual([`Blender/${SINTEL}`])
    expect(await library.thumbnail(inFolder('Blender', SINTEL))).toMatch(/\.jpg$/)
    expect(media.probes).toHaveLength(1)
  })

  it('rejects renaming a folder onto another folder, never merging them', async () => {
    await putIn('A', 'a.mp4')
    await putIn('B', 'b.mp4')
    await expect(library.renameFolder('A', 'b')).rejects.toMatchObject({ code: 'conflict' })
    expect(await refs()).toEqual(['A/a.mp4', 'B/b.mp4'])
  })

  it('links a playlist to one folder at most, and keeps the link on rename', async () => {
    const id = 'PLav6Lh0OmQlT1T6r9dmtH1oSz7d0rCvGm'
    await library.createFolder(`Movies [${id}]`)
    await library.createFolder('Mix')
    await expect(library.createFolder(`Other [${id}]`)).rejects.toMatchObject({
      code: 'conflict',
      message: 'This playlist is already linked to "Movies".',
    })
    await expect(library.renameFolder('Mix', `Mix [${id}]`)).rejects.toMatchObject({
      code: 'conflict',
    })
    expect(await library.renameFolder(`Movies [${id}]`, `Open movies [${id}]`)).toMatchObject({
      name: `Open movies [${id}]`,
    })
    expect(await library.renameFolder(`Open movies [${id}]`, 'Open movies')).toMatchObject({
      name: 'Open movies',
    })
    expect(await library.renameFolder('Mix', `Mix [${id}]`)).toMatchObject({
      name: `Mix [${id}]`,
    })
  })

  it('deletes a folder only when nothing at all is in it', async () => {
    await putIn('Media', 'clip.mp4')
    await putIn('Extras', '.DS_Store')
    await expect(library.deleteFolder('Media')).rejects.toMatchObject({
      code: 'conflict',
      message: `"Media" isn't empty. Move or delete its files first.`,
    })
    await expect(library.deleteFolder('Extras')).rejects.toThrow(/doesn't show/)
    expect(await readdir(dirs.downloads)).toEqual(expect.arrayContaining(['Media', 'Extras']))
  })

  it('refuses folder names outside the library', async () => {
    await expect(library.renameFolder('../config', 'x')).rejects.toMatchObject({
      code: 'not_found',
    })
    await expect(library.deleteFolder('.incomplete')).rejects.toMatchObject({ code: 'not_found' })
    expect(await library.thumbnail(inFolder('..', 'config/yt-dl.db'))).toBeNull()
  })
})

describe('Library folders differing only by case', () => {
  it('rejects a case-only rename onto a folder that already has that spelling', async () => {
    await mkdir(join(dirs.downloads, 'Foo'))
    await writeFile(join(dirs.downloads, 'Foo', 'a.mp4'), 'x')
    await mkdir(join(dirs.downloads, 'foo'))
    await writeFile(join(dirs.downloads, 'foo', 'b.mp4'), 'x')

    await expect(library.renameFolder('Foo', 'foo')).rejects.toMatchObject({ code: 'conflict' })
    expect((await readdir(dirs.downloads)).sort()).toEqual(['.incomplete', 'Foo', 'foo'])
    expect(
      (await library.list()).files.map((file) => `${file.folder}/${file.name}`).sort(),
    ).toEqual(['Foo/a.mp4', 'foo/b.mp4'])
  })
})

describe('Library folder spelling on a case-sensitive volume', () => {
  async function finaliseInto(folder: string, videoId: string) {
    const source = join(dirs.incomplete, `${videoId}.mp4`)
    await writeFile(source, 'video')
    return library.finalise({
      sourcePath: source,
      baseName: 'Clip',
      videoId,
      folder,
      sourceUrl: null,
      durationSec: null,
    })
  }
  const paths = async () =>
    (await library.list()).files.map((file) => `${file.folder}/${file.name}`).sort()

  it('saves into the existing folder’s own spelling and indexes it under that spelling', async () => {
    await mkdir(join(dirs.downloads, 'foo'))
    expect(await finaliseInto('Foo', 'id1')).toEqual({
      folder: 'foo',
      fileName: 'Clip [id1].mp4',
      skipped: false,
    })
    expect((await readdir(dirs.downloads)).sort()).toEqual(['.incomplete', 'foo'])
    expect(await readdir(join(dirs.downloads, 'foo'))).toEqual(['Clip [id1].mp4'])
    // The index key matches what a rescan finds on disk: the row survives rescans with its
    // probe result, where a pruned and re-added row would be probed again.
    await vi.waitFor(async () => expect((await library.list()).files[0]?.media).not.toBeNull())
    expect(await paths()).toEqual(['foo/Clip [id1].mp4'])
    expect(media.probes).toEqual([join(dirs.downloads, 'foo', 'Clip [id1].mp4')])
    expect(await library.folders()).toEqual([{ name: 'foo', empty: false }])
  })

  it('moves into the existing folder’s own spelling', async () => {
    await mkdir(join(dirs.downloads, 'foo'))
    await put('a.mp4')
    expect(await library.move(root('a.mp4'), 'FOO')).toMatchObject({ folder: 'foo' })
    expect(await readdir(join(dirs.downloads, 'foo'))).toEqual(['a.mp4'])
    expect(await paths()).toEqual(['foo/a.mp4'])
  })

  it('prefers the exact spelling when folders differ only by case, else the first by name', async () => {
    for (const folder of ['foo', 'Foo']) await mkdir(join(dirs.downloads, folder))
    expect(await finaliseInto('Foo', 'id1')).toMatchObject({ folder: 'Foo' })
    expect(await finaliseInto('foo', 'id2')).toMatchObject({ folder: 'foo' })
    expect(await finaliseInto('FOO', 'id3')).toMatchObject({ folder: 'Foo' })
    expect(await paths()).toEqual([
      'Foo/Clip [id1].mp4',
      'Foo/Clip [id3].mp4',
      'foo/Clip [id2].mp4',
    ])
  })
})

describe('Library folders changed outside the app', () => {
  it('picks up a folder renamed outside the app and prunes the old entries', async () => {
    await mkdir(join(dirs.downloads, 'Old'))
    await writeFile(join(dirs.downloads, 'Old', SINTEL), 'x')
    await library.list()
    await vi.waitFor(async () => expect((await library.list()).files[0]?.media).not.toBeNull())
    expect(await library.thumbnail({ folder: 'Old', name: SINTEL })).toMatch(/\.jpg$/)
    const before = (await library.list()).libraryRev

    await rename(join(dirs.downloads, 'Old'), join(dirs.downloads, 'New'))
    const after = await library.list()

    expect(after.files.map((file) => `${file.folder}/${file.name}`)).toEqual([`New/${SINTEL}`])
    expect(after.libraryRev).toBeGreaterThan(before)
    expect(await library.folders()).toEqual([{ name: 'New', empty: false }])
    // The old row's thumbnail is pruned; the file is probed again under its new path.
    expect(await readdir(dirs.thumbs)).toEqual([])
    expect(await library.thumbnail({ folder: 'Old', name: SINTEL })).toBeNull()
    await vi.waitFor(() => expect(media.probes).toHaveLength(2))
    expect(await library.thumbnail({ folder: 'New', name: SINTEL })).toMatch(/\.jpg$/)
  })
})
