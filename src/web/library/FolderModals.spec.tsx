import { describe, expect, it } from 'vitest'
import type { PlaylistPlacement } from '../lib/library.ts'
import { checkHint, folderLine, otherFolders, wrongFolderHint } from './FolderModals.tsx'

const placement = (overrides: Partial<PlaylistPlacement>): PlaylistPlacement => ({
  here: 0,
  elsewhere: [],
  missing: 0,
  unavailable: 0,
  suspect: null,
  ...overrides,
})

describe('Link to playlist wording', () => {
  it('describes the folder side', () => {
    expect(folderLine('Watch later', 0, 0)).toBe('“Watch later” is empty.')
    expect(folderLine('Family', 1, 0)).toBe('“Family” has 1 file, none from this playlist.')
    expect(folderLine('Clips', 1, 1)).toBe('“Clips” has 1 file, and it’s from this playlist.')
    expect(folderLine('Blender', 5, 5)).toBe('“Blender” has 5 files, all 5 from this playlist.')
    expect(folderLine('Blender', 9, 5)).toBe('“Blender” has 9 files, 5 from this playlist.')
  })

  it('lists other folders by label, past three only the top two', () => {
    expect(
      otherFolders([
        { folder: 'Blender', count: 5 },
        { folder: null, count: 1 },
      ]),
    ).toBe('“Blender” 5 · No folder 1')
    expect(
      otherFolders([
        { folder: 'Talks [PLabcdefghij12]', count: 4 },
        { folder: 'Blender', count: 3 },
        { folder: 'Family', count: 2 },
        { folder: null, count: 1 },
      ]),
    ).toBe('“Talks” 4 · “Blender” 3 · and 2 more')
  })

  it('says what a check downloads and what it skips', () => {
    expect(checkHint(placement({ missing: 7 }), 1)).toBe(
      'The folder keeps its name. Check for new videos then lists the 7 to download into this folder. The 1 in another folder is skipped and stays where it is.',
    )
    expect(checkHint(placement({ here: 13 }), 0)).toBe(
      'The folder keeps its name. It already has every available video, so a check has nothing to download yet.',
    )
    expect(checkHint(placement({ here: 2 }), 6)).toBe(
      'The folder keeps its name. Every available video is already in the library, so a check has nothing to download yet. The 6 in other folders are skipped and stay where they are.',
    )
    expect(checkHint(placement({ unavailable: 2 }), 0)).toBe(
      'The folder keeps its name. The playlist has no videos to download yet.',
    )
  })

  it('names the folder that was probably meant', () => {
    const suspect = { folder: 'Blender', count: 5 }
    expect(wrongFolderHint(placement({ suspect }), 'Watch later')).toBe(
      '“Blender” has 5 of this playlist’s videos and “Watch later” has none. To link “Blender” instead, cancel and choose Link to playlist… on that folder.',
    )
    expect(wrongFolderHint(placement({ here: 2, suspect }), 'Family')).toContain('“Family” has 2.')
    const linked = { folder: 'Uploads [UUabcdefghij12]', count: 5 }
    expect(wrongFolderHint(placement({ suspect: linked }), 'Watch later')).toBe(
      '“Uploads” has 5 of this playlist’s videos and “Watch later” has none. “Uploads” is linked to another playlist, so make sure this is the folder you want.',
    )
  })
})
