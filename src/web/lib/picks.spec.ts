import { describe, expect, it } from 'vitest'
import { MAX_BATCH_JOBS } from '../../shared/constants.ts'
import type { PlaylistEntry } from '../../shared/schemas/index.ts'
import {
  type BatchFolder,
  batchErrorMessage,
  firstBatch,
  folderOf,
  hasBadName,
  jobFor,
  NO_EDITS,
  type PickEdits,
  selectAllLabel,
} from './picks.ts'

const entry = (videoId: string, extra: Partial<PlaylistEntry> = {}): PlaylistEntry => ({
  videoId,
  url: `https://www.youtube.com/watch?v=${videoId}`,
  title: `Title ${videoId}`,
  uploader: 'Blender',
  durationSec: 90,
  thumbnailUrl: null,
  suggestedName: `Blender - Title ${videoId}`,
  suffix: ` [${videoId}].mp4`,
  suggestedFolder: 'Blender',
  existingFile: null,
  unavailable: null,
  ...extra,
})

const LINKED = 'Shorts [PLshortsBlender01]'
const batch: BatchFolder = {
  folder: LINKED,
  text: 'Shorts',
  choice: { kind: 'existing', name: LINKED, playlistId: 'PLshortsBlender01' },
}
const folderNames = [LINKED, 'Family']

describe('picks', () => {
  it('follows the batch folder until a row picks its own', () => {
    const edits: PickEdits = {
      ...NO_EDITS,
      folders: { a: { value: 'Shorts', picked: null }, b: { value: 'Family', picked: 'Family' } },
    }
    expect(folderOf(NO_EDITS, entry('a'), batch, folderNames)).toBe(LINKED)
    expect(folderOf(edits, entry('a'), batch, folderNames)).toBe(LINKED)
    expect(folderOf(edits, entry('b'), batch, folderNames)).toBe('Family')
  })

  it('always sends the folder, and the name only when it changed', () => {
    const edits: PickEdits = { ...NO_EDITS, names: { a: 'Blender - Title a', b: '  Mine ' } }
    expect(jobFor(edits, entry('a'), batch, folderNames)).toEqual({
      url: 'https://www.youtube.com/watch?v=a',
      customName: undefined,
      folder: LINKED,
    })
    expect(jobFor(edits, entry('b'), batch, folderNames).customName).toBe('Mine')
  })

  it('flags a picked row whose name or folder is only dots', () => {
    const edits: PickEdits = { ...NO_EDITS, names: { a: '..' } }
    expect(hasBadName([entry('a')], new Set(['a']), edits, batch)).toBe(true)
    expect(hasBadName([entry('a')], new Set(), edits, batch)).toBe(false)
  })

  it('ticks one batch of the selectable videos', () => {
    const entries = [entry('a'), entry('b', { unavailable: 'Members only' }), entry('c')]
    expect(firstBatch(entries)).toEqual(['a', 'c'])
    expect(selectAllLabel(2)).toBe('Select all new (2)')
    expect(selectAllLabel(MAX_BATCH_JOBS + 1)).toBe(
      `Select the first ${MAX_BATCH_JOBS} new (of ${MAX_BATCH_JOBS + 1})`,
    )
  })

  it('names the video a batch error is about', () => {
    expect(batchErrorMessage('Video 2: Bad name.', [entry('a'), entry('b')])).toBe(
      '“Title b”: Bad name.',
    )
    expect(batchErrorMessage('Something else.', [entry('a')])).toBe('Something else.')
  })
})
