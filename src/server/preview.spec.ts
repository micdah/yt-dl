import { describe, expect, it } from 'vitest'
import { playlistEntry } from './preview.ts'
import type { EntryInfo } from './ytdlp/probe.ts'

const entry: EntryInfo = {
  videoId: 'abc123',
  url: 'https://www.youtube.com/watch?v=abc123',
  title: 'Spring',
  uploader: null,
  channel: 'Blender Studio',
  durationSec: 464,
  thumbnailUrl: null,
  unavailable: null,
}

describe('playlistEntry', () => {
  it('names the video, falling back to the channel for its uploader', () => {
    expect(playlistEntry(entry, new Map(), new Map())).toEqual({
      videoId: 'abc123',
      url: entry.url,
      title: 'Spring',
      uploader: 'Blender Studio',
      durationSec: 464,
      thumbnailUrl: null,
      suggestedName: 'Blender Studio - Spring',
      suffix: ' [abc123].mp4',
      suggestedFolder: 'Blender Studio',
      existingFile: null,
      unavailable: null,
    })
  })

  it('points at the library file that already holds the video', () => {
    const file = { folder: 'Shorts', name: 'Spring [abc123].mp4' }
    expect(playlistEntry(entry, new Map([['abc123', file]]), new Map()).existingFile).toEqual(file)
  })

  it("marks a video that needed sign-in unavailable, keeping yt-dlp's own reason first", () => {
    const failures = new Map([['abc123', 'Age-restricted']])
    expect(playlistEntry(entry, new Map(), failures).unavailable).toBe('Age-restricted')
    expect(
      playlistEntry({ ...entry, unavailable: 'Members only' }, new Map(), failures).unavailable,
    ).toBe('Members only')
    const file = { folder: null, name: 'Spring [abc123].mp4' }
    expect(playlistEntry(entry, new Map([['abc123', file]]), failures).unavailable).toBeNull()
  })
})
