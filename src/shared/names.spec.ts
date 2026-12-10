import { describe, expect, it } from 'vitest'
import {
  folderLabel,
  isLinkablePlaylistId,
  linkedFolderName,
  splitIdSuffix,
  splitPlaylistSuffix,
  splitProtectedSuffix,
  youtubePlaylistUrl,
} from './names.ts'

describe('splitIdSuffix', () => {
  it('splits a trailing [id]', () => {
    expect(splitIdSuffix('Blender - Sintel [eRsGyueVLvQ]')).toEqual({
      base: 'Blender - Sintel',
      idSuffix: ' [eRsGyueVLvQ]',
    })
  })

  it('leaves names without an id alone, dots included', () => {
    expect(splitIdSuffix('Vol. 2')).toEqual({ base: 'Vol. 2', idSuffix: '' })
  })
})

describe('splitProtectedSuffix', () => {
  it('protects the id and extension, keeping a copy number editable', () => {
    expect(splitProtectedSuffix('Blender - Sintel (2) [eRsGyueVLvQ].mp4')).toEqual({
      baseName: 'Blender - Sintel (2)',
      suffix: ' [eRsGyueVLvQ].mp4',
    })
  })

  it('protects only the extension when there is no id', () => {
    expect(splitProtectedSuffix('Holiday 2025.mkv')).toEqual({
      baseName: 'Holiday 2025',
      suffix: '.mkv',
    })
  })
})

describe('playlist-linked folders', () => {
  const ID = 'PLav6Lh0OmQlT1T6r9dmtH1oSz7d0rCvGm'

  it.each([
    [ID, true],
    ['OLAK5uy_kDqN4sQxXy0Ew2gTcYcT9JvU6fZQ3', true],
    ['UUz75RVbH8q4ifAJ9t9q3Lyg', true],
    ['RDdQw4w9WgXcQ', false],
    ['WL', false],
    ['PL1', false],
    ['PL has spaces1', false],
  ])('treats %s as linkable: %s', (id, linkable) => {
    expect(isLinkablePlaylistId(id)).toBe(linkable)
  })

  it('splits a linked folder into its label and playlist id', () => {
    expect(splitPlaylistSuffix(`Blender Open Movies [${ID}]`)).toEqual({
      label: 'Blender Open Movies',
      playlistId: ID,
    })
    expect(folderLabel(`Mix [${ID}]`)).toBe('Mix')
  })

  it.each(['Photos [2024]', 'Mix', `[${ID}]`, `Mix[${ID}]`, `Mix [${ID}] extra`])(
    'leaves %s unlinked',
    (name) => {
      expect(splitPlaylistSuffix(name)).toEqual({ label: name, playlistId: null })
    },
  )

  it('builds the on-disk name and the playlist URL', () => {
    expect(linkedFolderName('Mix', ID)).toBe(`Mix [${ID}]`)
    expect(youtubePlaylistUrl(ID)).toBe(`https://www.youtube.com/playlist?list=${ID}`)
  })
})
