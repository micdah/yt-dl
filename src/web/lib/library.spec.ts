import { describe, expect, it } from 'vitest'
import type { LibraryFile, PlaylistEntry } from '../../shared/schemas/index.ts'
import {
  displayPath,
  fileDate,
  fileKey,
  filesToMove,
  filterFiles,
  playlistPlacement,
  resolveFolder,
  resolveFolderChoice,
  sortFiles,
  sortFolderNames,
  totalSize,
} from './library.ts'

const file = (name: string, createdAt: string, folder: string | null = null): LibraryFile => ({
  folder,
  name,
  baseName: name,
  suffix: '',
  kind: 'video',
  size: 1,
  createdAt,
  durationSec: null,
  sourceUrl: null,
  thumbnailUrl: '',
  media: null,
})

const files = [
  file('jawed - Me at the zoo [jNQXAC9IVRw].mp4', '2026-12-08T10:00:00Z'),
  file('Blender - Sintel [eRsGyueVLvQ].mp4', '2026-12-09T10:00:00Z'),
  file('Holiday 2025.mkv', '2025-08-02T10:00:00Z'),
  file('blender - Agent 327 [x].mp4', '2026-12-09T10:00:00Z'),
]
const names = (list: LibraryFile[]) => list.map((f) => f.name)

/** A file whose embedded date tag is `date`, as ffprobe reported it. */
const tagged = (name: string, createdAt: string, date: string | null): LibraryFile => ({
  ...file(name, createdAt),
  media: {
    formatName: null,
    bitRate: null,
    title: null,
    artist: null,
    date,
    chapters: 0,
    video: null,
    audio: null,
  },
})

describe('fileDate', () => {
  it('uses a whole-day date tag as the upload date, at noon UTC', () => {
    expect(fileDate(tagged('a.mp4', '2026-12-09T10:00:00.000Z', '2014-11-10'))).toEqual({
      at: '2014-11-10T00:00:00.000Z',
      uploaded: true,
    })
  })

  it('falls back to the Added date for a partial or invalid tag, no tag or no media details', () => {
    const added = '2026-12-09T10:00:00.000Z'
    for (const entry of [
      tagged('a.mp3', added, '2014'),
      tagged('d.mp4', added, '0000-00-00'),
      tagged('e.mp4', added, '2014-02-30'),
      tagged('b.mp4', added, null),
      file('c.mp4', added),
    ]) {
      expect(fileDate(entry)).toEqual({ at: added, uploaded: false })
    }
  })
})

describe('sortFiles', () => {
  it('sorts by name case-insensitively', () => {
    expect(names(sortFiles(files, 'name-asc'))).toEqual([
      'blender - Agent 327 [x].mp4',
      'Blender - Sintel [eRsGyueVLvQ].mp4',
      'Holiday 2025.mkv',
      'jawed - Me at the zoo [jNQXAC9IVRw].mp4',
    ])
  })

  it('sorts newest first, breaking ties by name', () => {
    expect(names(sortFiles(files, 'newest'))).toEqual([
      'blender - Agent 327 [x].mp4',
      'Blender - Sintel [eRsGyueVLvQ].mp4',
      'jawed - Me at the zoo [jNQXAC9IVRw].mp4',
      'Holiday 2025.mkv',
    ])
  })

  it('sorts by upload date where known, else by the Added date', () => {
    const mixed = [
      tagged('zoo.mp4', '2026-12-09T10:00:00.000Z', '2005-04-24'),
      file('fresh.mp4', '2026-12-10T08:00:00.000Z'),
      tagged('album.mp3', '2025-08-02T12:00:00.000Z', '2014'),
      tagged('sintel.mp4', '2026-01-01T10:00:00.000Z', '2010-09-27'),
      tagged('b-same-day.mp4', '2020-01-01T10:00:00.000Z', '2010-09-27'),
    ]
    expect(names(sortFiles(mixed, 'newest'))).toEqual([
      'fresh.mp4',
      'album.mp3',
      'b-same-day.mp4',
      'sintel.mp4',
      'zoo.mp4',
    ])
    expect(names(sortFiles(mixed, 'oldest'))).toEqual([
      'zoo.mp4',
      'b-same-day.mp4',
      'sintel.mp4',
      'album.mp3',
      'fresh.mp4',
    ])
  })

  it('does not mutate its input', () => {
    const copy = [...files]
    sortFiles(files, 'name-desc')
    expect(files).toEqual(copy)
  })
})

describe('filterFiles', () => {
  it('matches a case-insensitive substring of the name', () => {
    expect(names(filterFiles(files, ' BLENDER '))).toEqual([
      'Blender - Sintel [eRsGyueVLvQ].mp4',
      'blender - Agent 327 [x].mp4',
    ])
  })

  it('returns everything for an empty query', () => {
    expect(filterFiles(files, '')).toHaveLength(files.length)
  })
})

describe('totalSize', () => {
  it('sums the file sizes', () => {
    const sized = [
      { ...file('a.mp4', '2026-12-09T10:00:00Z'), size: 1_500 },
      { ...file('b.mp4', '2026-12-09T10:00:00Z'), size: 2_000_000 },
    ]
    expect(totalSize(sized)).toBe(2_001_500)
    expect(totalSize([])).toBe(0)
  })
})

describe('folders', () => {
  it('breaks a name tie between folders by the folder', () => {
    const sorted = sortFiles(
      [
        file('a.mp4', '2026-01-01', 'Zed'),
        file('a.mp4', '2026-01-01', 'Alpha'),
        file('b.mp4', '2026-01-01'),
      ],
      'name-asc',
    )
    expect(sorted.map((item) => item.folder)).toEqual(['Alpha', 'Zed', null])
  })

  it('sorts folder names like file names: case-insensitive, numbers by value', () => {
    expect(sortFolderNames(['music', 'Blender', 'Season 10', 'Season 2'])).toEqual([
      'Blender',
      'music',
      'Season 2',
      'Season 10',
    ])
  })

  it('shows a file with its folder', () => {
    expect(displayPath({ folder: 'Blender', name: 'a.mp4' })).toBe('Blender / a.mp4')
    expect(displayPath({ folder: null, name: 'a.mp4' })).toBe('a.mp4')
  })
})

describe('moving several files', () => {
  it('keys files by folder and name, since names repeat across folders', () => {
    expect(fileKey({ folder: 'A', name: 'x.mp4' })).not.toBe(
      fileKey({ folder: null, name: 'x.mp4' }),
    )
  })

  it('resolves a target to an exact folder, else one that differs by case only', () => {
    const folders = ['Blender', 'blender studio']
    expect(resolveFolder('Blender', folders)).toBe('Blender')
    expect(resolveFolder('BLENDER STUDIO', folders)).toBe('blender studio')
    expect(resolveFolder('Shorts', folders)).toBe('Shorts')
    expect(resolveFolder(null, folders)).toBeNull()
  })

  it('leaves out the files already in the target folder', () => {
    const inBlender = file('a.mp4', '2026-01-01T00:00:00Z', 'Blender')
    const inRoot = file('b.mp4', '2026-01-01T00:00:00Z')
    expect(filesToMove([inBlender, inRoot], 'blender', ['Blender'])).toEqual([inRoot])
    expect(filesToMove([inBlender, inRoot], null, ['Blender'])).toEqual([inBlender])
  })
})

describe('resolveFolderChoice', () => {
  const ID = 'PLav6Lh0OmQlT1T6r9dmtH1oSz7d0rCvGm'
  const OTHER = 'PLx7Qm2aRd9cTzKpL0vB3nWfY8sHjE1uGo'
  const folders = ['Blender', 'Mix', `Mix [${OTHER}]`, `Road trip [${OTHER}x]`, `Movies [${ID}]`]
  const playlist = { playlistId: ID, linkable: true }

  it('treats an empty field as no folder', () => {
    expect(resolveFolderChoice('  ', null, folders)).toEqual({ kind: 'root' })
  })

  it('keeps a picked folder apart from one with the same label', () => {
    expect(resolveFolderChoice('Mix', `Mix [${OTHER}]`, folders)).toMatchObject({
      kind: 'existing',
      name: `Mix [${OTHER}]`,
    })
    expect(resolveFolderChoice('Mix', null, folders)).toMatchObject({ name: 'Mix' })
  })

  it('outside a playlist, matches a label when no on-disk name does', () => {
    expect(resolveFolderChoice('road TRIP', null, folders)).toMatchObject({
      kind: 'existing',
      name: `Road trip [${OTHER}x]`,
    })
    expect(resolveFolderChoice('Shorts', null, folders)).toEqual({
      kind: 'new',
      name: 'Shorts',
      playlistId: null,
    })
  })

  it("for a playlist, matches only its own linked folder's label and links new folders", () => {
    expect(resolveFolderChoice('movies', null, folders, playlist)).toMatchObject({
      kind: 'existing',
      name: `Movies [${ID}]`,
      playlistId: ID,
    })
    const unlinked = folders.filter((name) => !name.includes(ID))
    expect(resolveFolderChoice('Road trip', null, unlinked, playlist)).toEqual({
      kind: 'new',
      name: `Road trip [${ID}]`,
      playlistId: ID,
    })
    expect(resolveFolderChoice('Blender', null, unlinked, playlist)).toMatchObject({
      kind: 'existing',
      name: 'Blender',
      playlistId: null,
    })
  })

  it('leaves a new folder unlinked when the playlist is linked elsewhere or not linkable', () => {
    expect(resolveFolderChoice('Shorts', null, folders, playlist)).toEqual({
      kind: 'new',
      name: 'Shorts',
      playlistId: null,
    })
    expect(
      resolveFolderChoice('Shorts', null, ['Blender'], { playlistId: 'UCfake', linkable: false }),
    ).toEqual({ kind: 'new', name: 'Shorts', playlistId: null })
  })

  it('shows a linked folder by its label in a path', () => {
    expect(displayPath({ folder: `Movies [${ID}]`, name: 'Sintel [abc].mp4' })).toBe(
      'Movies / Sintel [abc].mp4',
    )
  })
})

describe('playlistPlacement', () => {
  let next = 0
  const entry = (where: string | null | undefined, unavailable: string | null = null) => {
    const videoId = `video${next++}`
    return {
      videoId,
      url: `https://www.youtube.com/watch?v=${videoId}`,
      title: null,
      uploader: null,
      durationSec: null,
      thumbnailUrl: null,
      suggestedName: videoId,
      suffix: ` [${videoId}].mp4`,
      suggestedFolder: null,
      // undefined: not in the library.
      existingFile: where === undefined ? null : { folder: where, name: `${videoId}.mp4` },
      unavailable,
    } satisfies PlaylistEntry
  }
  const times = (n: number, where: string | null | undefined) =>
    Array.from({ length: n }, () => entry(where))

  it('counts a fresh playlist as missing, with nothing to suspect', () => {
    expect(playlistPlacement(times(3, undefined), 'Watch later')).toEqual({
      here: 0,
      elsewhere: [],
      missing: 3,
      unavailable: 0,
      suspect: null,
    })
  })

  it('counts videos in this folder, and those that are unavailable only as unavailable', () => {
    const entries = [
      ...times(2, 'Blender'),
      ...times(1, undefined),
      entry('Blender', 'Members only'),
    ]
    expect(playlistPlacement(entries, 'Blender')).toEqual({
      here: 2,
      elsewhere: [],
      missing: 1,
      unavailable: 1,
      suspect: null,
    })
  })

  it('lists other folders by count, then name, and suspects none while this folder leads', () => {
    const entries = [
      ...times(5, 'Blender'),
      ...times(1, 'Studio'),
      ...times(2, 'Family'),
      ...times(1, 'Archive'),
    ]
    const placement = playlistPlacement(entries, 'Blender')
    expect(placement.elsewhere).toEqual([
      { folder: 'Family', count: 2 },
      { folder: 'Archive', count: 1 },
      { folder: 'Studio', count: 1 },
    ])
    expect(placement.suspect).toBeNull()
  })

  it('suspects the folder holding more of the playlist than this one', () => {
    const entries = [...times(1, 'Family'), ...times(5, 'Blender'), ...times(1, 'Studio')]
    expect(playlistPlacement(entries, 'Family').suspect).toEqual({ folder: 'Blender', count: 5 })
  })

  it('counts a folder that already has every available video as complete', () => {
    const entries = [...times(4, 'Blender'), entry(undefined, 'Members only')]
    expect(playlistPlacement(entries, 'Blender')).toEqual({
      here: 4,
      elsewhere: [],
      missing: 0,
      unavailable: 1,
      suspect: null,
    })
  })

  it('names the first by name when two other folders tie for the most', () => {
    const entries = [...times(3, 'Studio'), ...times(3, 'Blender')]
    expect(playlistPlacement(entries, 'Watch later').suspect).toEqual({
      folder: 'Blender',
      count: 3,
    })
  })

  it('suspects nothing on a tie', () => {
    const entries = [...times(3, 'Blender'), ...times(3, 'Studio')]
    expect(playlistPlacement(entries, 'Blender').suspect).toBeNull()
  })

  it('never suspects the root, which cannot be linked', () => {
    const entries = [...times(6, null), ...times(2, 'Studio')]
    const placement = playlistPlacement(entries, 'Watch later')
    expect(placement.elsewhere[0]).toEqual({ folder: null, count: 6 })
    expect(placement.suspect).toEqual({ folder: 'Studio', count: 2 })
    expect(playlistPlacement(times(6, null), 'Watch later').suspect).toBeNull()
  })
})
