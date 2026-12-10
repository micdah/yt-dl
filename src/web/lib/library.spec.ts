import { describe, expect, it } from 'vitest'
import type { LibraryFile } from '../../shared/api.ts'
import {
  displayPath,
  fileKey,
  filesToMove,
  filterFiles,
  resolveFolder,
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
