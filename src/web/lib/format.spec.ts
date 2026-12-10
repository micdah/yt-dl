import { describe, expect, it } from 'vitest'
import { formatBytes, formatDay, formatDuration, isHttpUrl, shortUrl } from './format.ts'

describe('formatBytes', () => {
  it.each([
    [0, '0 B'],
    [999, '999 B'],
    [1_500, '1.5 kB'],
    [512_000_000, '512 MB'],
    [1_234_000_000, '1.2 GB'],
  ])('%d → %s', (bytes, expected) => {
    expect(formatBytes(bytes)).toBe(expected)
  })
})

describe('formatDuration', () => {
  it.each([
    [19, '0:19'],
    [635, '10:35'],
    [3723, '1:02:03'],
  ])('%d → %s', (seconds, expected) => {
    expect(formatDuration(seconds)).toBe(expected)
  })
})

describe('formatDay', () => {
  it('shows the tagged day whatever the local time zone', () => {
    expect(formatDay('2014-11-10')).toBe('10 Nov 2014')
    expect(formatDay('2014-11-10T00:00:00.000Z')).toBe('10 Nov 2014')
  })
})

describe('isHttpUrl', () => {
  it('accepts http and https only', () => {
    expect(isHttpUrl('https://youtu.be/x')).toBe(true)
    expect(isHttpUrl('http://example.com')).toBe(true)
    expect(isHttpUrl('www.youtube.com/watch?v=x')).toBe(false)
    expect(isHttpUrl('file:///etc/passwd')).toBe(false)
  })
})

describe('shortUrl', () => {
  it('drops scheme and www', () => {
    expect(shortUrl('https://www.youtube.com/watch?v=x')).toBe('youtube.com/watch?v=x')
  })
})
