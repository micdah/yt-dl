import { describe, expect, it } from 'vitest'
import { EmptyPlaylistError, type PlaylistInfo, parseProbe } from './probe.ts'

const URL = 'https://www.youtube.com/playlist?list=PL1'

const entry = (id: string, extra: Record<string, unknown> = {}) => ({
  _type: 'url',
  ie_key: 'Youtube',
  id,
  url: `https://www.youtube.com/watch?v=${id}`,
  title: `Title ${id}`,
  duration: 60,
  uploader: 'Entry Uploader',
  channel: 'Entry Channel',
  thumbnails: [
    { url: `https://i.ytimg.com/vi/${id}/small.jpg` },
    { url: `https://i.ytimg.com/vi/${id}/big.jpg` },
  ],
  live_status: null,
  availability: null,
  ...extra,
})

const playlist = (entries: unknown[], extra: Record<string, unknown> = {}) =>
  JSON.stringify({
    _type: 'playlist',
    id: 'PL1',
    title: 'My list',
    uploader: 'List Owner',
    channel: 'List Channel',
    webpage_url: URL,
    entries,
    ...extra,
  })

const parsePlaylist = (json: string) => parseProbe(json, URL) as PlaylistInfo

describe('parseProbe', () => {
  it('reads a single video', () => {
    const json = JSON.stringify({
      id: 'abc',
      title: 'T',
      uploader: '',
      channel: 'C',
      duration: 12,
      thumbnail: 'https://img/abc.jpg',
      webpage_url: 'https://www.youtube.com/watch?v=abc',
      live_status: 'not_live',
    })
    expect(parseProbe(json, 'https://youtu.be/abc')).toEqual({
      kind: 'video',
      videoId: 'abc',
      title: 'T',
      uploader: null,
      channel: 'C',
      durationSec: 12,
      thumbnailUrl: 'https://img/abc.jpg',
      webpageUrl: 'https://www.youtube.com/watch?v=abc',
    })
  })

  it('reads a playlist and its entries, taking the largest thumbnail', () => {
    expect(parsePlaylist(playlist([entry('a1')]))).toEqual({
      kind: 'playlist',
      playlistId: 'PL1',
      title: 'My list',
      uploader: 'List Owner',
      channel: 'List Channel',
      webpageUrl: URL,
      linkable: false,
      entries: [
        {
          videoId: 'a1',
          url: 'https://www.youtube.com/watch?v=a1',
          title: 'Title a1',
          uploader: 'Entry Uploader',
          channel: 'Entry Channel',
          durationSec: 60,
          thumbnailUrl: 'https://i.ytimg.com/vi/a1/big.jpg',
          unavailable: null,
        },
      ],
    })
  })

  it('marks YouTube playlists as linkable to a folder', () => {
    const id = 'PLav6Lh0OmQlT1T6r9dmtH1oSz7d0rCvGm'
    const at = (webpageUrl: string, playlistId = id) =>
      parsePlaylist(playlist([entry('a1')], { id: playlistId, webpage_url: webpageUrl })).linkable
    expect(at(`https://www.youtube.com/playlist?list=${id}`)).toBe(true)
    expect(at('https://www.youtube.com/@BlenderStudio/videos', 'UCz75RVbH8q4ifAJ9t9q3Lyg')).toBe(
      false,
    )
    expect(at(`https://vimeo.com/showcase/${id}`)).toBe(false)
  })

  it("falls back to the playlist's uploader for entries without one (channel tabs)", () => {
    const [first] = parsePlaylist(
      playlist([entry('a1', { uploader: null, channel: null })]),
    ).entries
    expect(first).toMatchObject({ uploader: 'List Owner', channel: 'List Channel' })
  })

  it('leaves out private, deleted, live and upcoming entries', () => {
    const { entries } = parsePlaylist(
      playlist([
        entry('p1', { title: '[Private video]', duration: null }),
        entry('p2', { availability: 'private' }),
        entry('h1', { title: null, availability: null, duration: null }),
        entry('d1', { title: '[Deleted video]' }),
        entry('u1', { live_status: 'is_upcoming' }),
        entry('l1', { live_status: 'is_live' }),
        entry('ok', { availability: 'public', live_status: 'not_live' }),
      ]),
    )
    expect(entries.map((item) => item.videoId)).toEqual(['ok'])
  })

  it("keeps other sites' entries without a title", () => {
    const { entries } = parsePlaylist(
      playlist([entry('x1', { ie_key: 'Dailymotion', title: null, url: 'https://dai.ly/x1' })]),
    )
    expect(entries.map((item) => item.videoId)).toEqual(['x1'])
  })

  it('keeps members-only and Premium entries, marked with a reason', () => {
    const { entries } = parsePlaylist(
      playlist([
        entry('m1', { availability: 'subscriber_only' }),
        entry('pr', { availability: 'premium_only' }),
        entry('ok'),
      ]),
    )
    expect(entries.map((item) => item.unavailable)).toEqual(['Members only', 'Premium only', null])
  })

  it('drops duplicates, nested lists and entries without an http(s) URL', () => {
    const { entries } = parsePlaylist(
      playlist([
        entry('a1'),
        entry('a1'),
        { _type: 'url', ie_key: 'YoutubeTab', id: 'UC1', url: 'https://www.youtube.com/@x/videos' },
        { _type: 'playlist', id: 'PL2', url: 'https://www.youtube.com/playlist?list=PL2' },
        entry('rel', { url: 'rel' }),
        entry('b2'),
      ]),
    )
    expect(entries.map((item) => item.videoId)).toEqual(['a1', 'b2'])
  })

  it('rejects a list of lists, and a playlist without visible videos', () => {
    const tabs = playlist([
      { _type: 'url', ie_key: 'YoutubeTab', id: 'UC1', url: 'https://www.youtube.com/@x/videos' },
    ])
    expect(() => parseProbe(tabs, URL)).toThrow(
      expect.objectContaining({
        code: 'unsupported',
        message: 'This link lists playlists, not videos. Open one of them.',
      }),
    )
    const noVideos = expect.objectContaining({
      code: 'unsupported',
      message: 'This playlist has no videos.',
    })
    expect(() => parseProbe(playlist([]), URL)).toThrow(noVideos)
    const onlyHidden = playlist([
      entry('p1', { title: '[Private video]' }),
      entry('h1', { title: null }),
    ])
    expect(() => parseProbe(onlyHidden, URL)).toThrow(noVideos)
    expect(() => parseProbe(onlyHidden, URL)).toThrow(
      expect.objectContaining({
        playlist: expect.objectContaining({ playlistId: 'PL1', entries: [] }),
      }),
    )
    expect(() => parseProbe(onlyHidden, URL)).toThrow(EmptyPlaylistError)
  })

  it.each([
    [{ _type: 'multi_video', id: 'x' }, 'unsupported'],
    [{ id: 'x', live_status: 'is_live' }, 'unsupported'],
    [{ id: 'x', live_status: 'is_upcoming' }, 'unsupported'],
    [{ title: 'no id' }, 'probe_failed'],
  ])('rejects %j', (info, code) => {
    expect(() => parseProbe(JSON.stringify(info), URL)).toThrow(expect.objectContaining({ code }))
  })

  it('rejects unreadable output', () => {
    expect(() => parseProbe('not json', URL)).toThrow(
      expect.objectContaining({ code: 'probe_failed' }),
    )
    expect(() => parseProbe('null', URL)).toThrow(expect.objectContaining({ code: 'probe_failed' }))
  })
})
