import { describe, expect, it } from 'vitest'
import { playlistUrlOf } from './url.ts'

describe('playlistUrlOf', () => {
  it.each([
    'https://www.youtube.com/watch?v=abc&list=PL1&index=3',
    'https://m.youtube.com/watch?list=PL1&v=abc',
    'https://music.youtube.com/watch?v=abc&list=PL1',
    'https://youtu.be/abc?list=PL1',
  ])('finds the playlist behind %s', (url) => {
    expect(playlistUrlOf(url)).toBe('https://www.youtube.com/playlist?list=PL1')
  })

  it.each([
    'https://www.youtube.com/watch?v=abc',
    'https://www.youtube.com/playlist?list=PL1',
    'https://www.youtube.com/watch?v=abc&list=RDabc',
    'https://example.com/watch?v=abc&list=PL1',
    'not a url',
  ])('returns null for %s', (url) => {
    expect(playlistUrlOf(url)).toBeNull()
  })
})
