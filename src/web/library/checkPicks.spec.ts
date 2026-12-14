import { describe, expect, it, vi } from 'vitest'
import type { CheckFolderResponse, PlaylistEntry } from '../../shared/schemas/index.ts'
import {
  assignDefaults,
  claimOf,
  countsLine,
  type FolderPicks,
  nothingNew,
  pickable,
  queuedMessage,
  statusLine,
} from './checkPicks.ts'

vi.mock('../../shared/constants.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../shared/constants.ts')>()),
  MAX_BATCH_JOBS: 3,
}))

const entry = (videoId: string): PlaylistEntry => ({
  videoId,
  url: `https://www.youtube.com/watch?v=${videoId}`,
  title: videoId,
  uploader: null,
  durationSec: null,
  thumbnailUrl: null,
  suggestedName: videoId,
  suffix: ` [${videoId}].mp4`,
  suggestedFolder: null,
  existingFile: null,
  unavailable: null,
})
const ids = (picks: FolderPicks, folder: string): string[] => [...(picks[folder] ?? [])].sort()
const ORDER = ['A [PLaaaaaaaaaaaa]', 'B [PLbbbbbbbbbbbb]']
const [A, B] = ORDER as [string, string]

describe('checkPicks', () => {
  it('ticks a shared video in the first folder by name, whichever check finishes first', () => {
    let picks = assignDefaults({}, ORDER, B, [entry('x'), entry('y')], new Set())
    expect(ids(picks, B)).toEqual(['x', 'y'])
    picks = assignDefaults(picks, ORDER, A, [entry('x'), entry('z')], new Set())
    expect(ids(picks, A)).toEqual(['x', 'z'])
    expect(ids(picks, B)).toEqual(['y'])
    expect(claimOf(picks, 'x', B)).toBe(A)
    expect(pickable(picks, B, [entry('x'), entry('y')])).toEqual(['y'])
  })

  it('leaves a video where a person ticked it', () => {
    const picks = assignDefaults({}, ORDER, B, [entry('x')], new Set())
    const next = assignDefaults(picks, ORDER, A, [entry('x')], new Set(['x']))
    expect(ids(next, A)).toEqual([])
    expect(ids(next, B)).toEqual(['x'])
  })

  it('doesn’t tick a video again in a later folder once a person unticked it', () => {
    let picks = assignDefaults({}, ORDER, A, [entry('x')], new Set())
    picks = { ...picks, [A]: new Set() }
    picks = assignDefaults(picks, ORDER, B, [entry('x'), entry('y')], new Set(['x']))
    expect(ids(picks, A)).toEqual([])
    expect(ids(picks, B)).toEqual(['y'])
  })

  it('ticks one batch per folder', () => {
    const picks = assignDefaults({}, ORDER, A, ['a', 'b', 'c', 'd'].map(entry), new Set())
    expect(ids(picks, A)).toEqual(['a', 'b', 'c'])
  })

  it('words what the checks found', () => {
    const result: CheckFolderResponse = {
      playlistId: 'PL1',
      title: 'List',
      uploader: null,
      entries: [entry('a')],
      inLibrary: 6,
      pending: 2,
      unavailable: 1,
    }
    expect(countsLine(result)).toBe(
      '1 new · 2 still downloading · 6 already in library · 1 unavailable',
    )
    expect(
      statusLine({ folders: 4, finished: 1, newVideos: 0, withNew: 0, upToDate: 0, failed: 0 }),
    ).toBe('Checking 4 playlists · 1 of 4 done')
    expect(
      statusLine({ folders: 4, finished: 4, newVideos: 8, withNew: 2, upToDate: 1, failed: 1 }),
    ).toBe('4 playlists checked · 8 new videos in 2 folders · 1 up to date · 1 couldn’t be checked')
    expect(nothingNew('Shorts', 0).title).toBe('“Shorts” is up to date')
    expect(nothingNew('Shorts', 1).text).toBe('1 video from an earlier check is still downloading.')
    expect(queuedMessage(3, ['Shorts'], 0)).toBe('Queued 3 new videos into “Shorts”.')
    expect(queuedMessage(5, ['Shorts', 'Talks'], 2)).toBe(
      'Queued 5 new videos into 2 folders. 2 more are waiting: check again when these are done.',
    )
  })
})
