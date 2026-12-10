import { describe, expect, it } from 'vitest'
import {
  defaultFolder,
  fileNameFor,
  inferredBaseName,
  pickFreeName,
  playlistFolder,
  sanitiseBaseName,
  sanitiseFolderName,
  sanitiseId,
  stripMediaExtension,
} from './naming.ts'

const video = (overrides: Partial<Parameters<typeof inferredBaseName>[0]> = {}) => ({
  id: 'aqz-KE-bpKQ',
  title: 'Big Buck Bunny',
  uploader: 'Blender',
  channel: null,
  ...overrides,
})

describe('sanitiseBaseName', () => {
  it('replaces Windows-reserved characters with look-alikes', () => {
    expect(sanitiseBaseName('a/b\\c:d*e?f"g<h>i|j')).toBe('a⧸b⧹c：d＊e？f＂g＜h＞i｜j')
  })

  it('strips control characters and collapses whitespace', () => {
    expect(sanitiseBaseName('a\u0000b\tc\n  d')).toBe('ab c d')
  })

  it('trims dots and spaces so names are never hidden or relative', () => {
    expect(sanitiseBaseName(' ..hidden. ')).toBe('hidden')
    expect(sanitiseBaseName('..')).toBeNull()
    expect(sanitiseBaseName(' . ')).toBeNull()
    expect(sanitiseBaseName('')).toBeNull()
  })

  it('cannot produce a path', () => {
    expect(sanitiseBaseName('../etc/passwd')).toBe('⧸etc⧸passwd')
  })

  it('prefixes Windows device names', () => {
    expect(sanitiseBaseName('CON')).toBe('_CON')
    expect(sanitiseBaseName('nul.txt')).toBe('_nul.txt')
    expect(sanitiseBaseName('console')).toBe('console')
  })

  it('truncates to 200 UTF-8 bytes on a code-point boundary', () => {
    const result = sanitiseBaseName('ø'.repeat(150)) ?? ''
    expect(Buffer.byteLength(result)).toBe(200)
    expect(result).toBe('ø'.repeat(100))
  })

  it('keeps percent signs', () => {
    expect(sanitiseBaseName('100% done')).toBe('100% done')
  })
})

describe('inferredBaseName', () => {
  it('is "<uploader> - <title>"', () => {
    expect(inferredBaseName(video())).toBe('Blender - Big Buck Bunny')
  })

  it('rewrites " - " in the uploader so the first " - " ends it', () => {
    expect(inferredBaseName(video({ uploader: 'Foo - Bar', title: 'A - B' }))).toBe(
      'Foo – Bar - A - B',
    )
  })

  it('falls back to channel, then Unknown, and to the id for a missing title', () => {
    expect(inferredBaseName(video({ uploader: null, channel: 'Chan' }))).toBe(
      'Chan - Big Buck Bunny',
    )
    expect(inferredBaseName(video({ uploader: null, title: null }))).toBe('Unknown - aqz-KE-bpKQ')
  })

  it('truncates the title before the uploader', () => {
    const result = inferredBaseName(video({ title: 'x'.repeat(300) }))
    expect(result.startsWith('Blender - xxx')).toBe(true)
    expect(Buffer.byteLength(result)).toBe(200)
  })

  it('shortens a very long uploader so some title remains', () => {
    const result = inferredBaseName(video({ uploader: 'u'.repeat(300), title: 'Title' }))
    expect(result).toBe(`${'u'.repeat(100)} - Title`)
  })
})

describe('ids and file names', () => {
  it('keeps brackets out of ids', () => {
    expect(sanitiseId('a[b]c')).toBe('a［b］c')
    expect(sanitiseId('')).toBe('unknown')
  })

  it('builds names with the copy number before the id', () => {
    expect(fileNameFor('Blender - Sintel', 'eRsGyueVLvQ', '.mp4')).toBe(
      'Blender - Sintel [eRsGyueVLvQ].mp4',
    )
    expect(fileNameFor('Blender - Sintel', 'eRsGyueVLvQ', '.mp4', 2)).toBe(
      'Blender - Sintel (2) [eRsGyueVLvQ].mp4',
    )
  })

  it('picks the first free name, case-insensitively', () => {
    const taken = new Set([
      'blender - sintel [ersgyuevlvq].mp4',
      'blender - sintel (2) [ersgyuevlvq].mp4',
    ])
    expect(pickFreeName('Blender - Sintel', 'eRsGyueVLvQ', '.mp4', taken)).toBe(
      'Blender - Sintel (3) [eRsGyueVLvQ].mp4',
    )
  })

  it('strips a trailing media extension from custom names', () => {
    expect(stripMediaExtension('My video.MP4')).toBe('My video')
    expect(stripMediaExtension('Version 1.5')).toBe('Version 1.5')
  })
})

describe('folder names', () => {
  it('uses the file-name sanitiser without rewriting dashes', () => {
    expect(sanitiseFolderName('  AC/DC - Live: 1991 ')).toBe('AC⧸DC - Live： 1991')
    expect(sanitiseFolderName('..')).toBeNull()
    expect(sanitiseFolderName('nul')).toBe('_nul')
  })

  it('truncates to 100 UTF-8 bytes', () => {
    const name = sanitiseFolderName('é'.repeat(80)) ?? ''
    expect(Buffer.byteLength(name)).toBe(100)
  })

  it("keeps a playlist link's ` [<id>]` whole and truncates the label instead", () => {
    const id = 'PLav6Lh0OmQlT1T6r9dmtH1oSz7d0rCvGm'
    expect(sanitiseFolderName(` Open: Movies  [${id}]`)).toBe(`Open： Movies [${id}]`)
    const long = sanitiseFolderName(`${'é'.repeat(80)} [${id}]`) ?? ''
    expect(long.endsWith(` [${id}]`)).toBe(true)
    expect(Buffer.byteLength(long)).toBeLessThanOrEqual(100)
    expect(sanitiseFolderName(`.. [${id}]`)).toBeNull()
    expect(sanitiseFolderName('Photos [2024]')).toBe('Photos [2024]')
  })

  it('defaults a playlist to its linked folder, else a new one named after it', () => {
    const id = 'PLav6Lh0OmQlT1T6r9dmtH1oSz7d0rCvGm'
    const playlist = { playlistId: id, linkable: true, title: 'Open: Movies' }
    expect(playlistFolder(playlist, ['Blender', `Renamed [${id}]`])).toBe(`Renamed [${id}]`)
    expect(playlistFolder(playlist, ['Blender'])).toBe(`Open： Movies [${id}]`)
    expect(playlistFolder({ ...playlist, linkable: false }, [`Renamed [${id}]`])).toBe(
      'Open： Movies',
    )
    expect(playlistFolder({ ...playlist, title: null }, [])).toBeNull()
  })

  it('defaults to the uploader, else the channel, else no folder', () => {
    expect(defaultFolder({ uploader: 'Blender', channel: 'Blender Studio' })).toBe('Blender')
    expect(defaultFolder({ uploader: null, channel: 'Blender Studio' })).toBe('Blender Studio')
    expect(defaultFolder({ uploader: null, channel: null })).toBeNull()
    expect(defaultFolder({ uploader: ' . ', channel: null })).toBeNull()
  })
})
