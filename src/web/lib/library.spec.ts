import { describe, expect, it } from 'vitest'
import type { LibraryFile } from '../../shared/api.ts'
import { filterFiles, sortFiles, totalSize } from './library.ts'

const file = (name: string, createdAt: string): LibraryFile => ({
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
