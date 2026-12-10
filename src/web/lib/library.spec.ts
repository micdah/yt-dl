import { describe, expect, it } from 'vitest'
import type { LibraryFile } from '../../shared/api.ts'
import {
  displayPath,
  fileKey,
  filesToMove,
  filterFiles,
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
