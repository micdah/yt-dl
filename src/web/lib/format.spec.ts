import { describe, expect, it } from 'vitest'
import {
  formatBytes,
  formatDay,
  formatDuration,
  formatLogDay,
  formatLogTime,
  isHttpUrl,
  logEntryText,
  shortUrl,
} from './format.ts'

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

describe('log formatting', () => {
  const at = new Date(2026, 11, 11, 14, 3, 22, 418)

  it('shows an entry time to the millisecond, in local time', () => {
    expect(formatLogTime(at.toISOString())).toBe('14:03:22.418')
  })

  it('names today in the day header', () => {
    const yesterday = new Date(2026, 11, 10, 23, 59)
    expect(formatLogDay(at.toISOString(), at)).toBe('Today · Fri 11 Dec 2026')
    expect(formatLogDay(yesterday.toISOString(), at)).toBe('Thu 10 Dec 2026')
  })

  it('writes an entry as text with its fields and stack', () => {
    const text = logEntryText({
      cursor: '7',
      time: '2026-12-11T13:03:22.418Z',
      level: 'error',
      msg: 'Job 7b02 failed',
      area: 'jobs',
      req: 12,
      err: { type: 'Error', message: 'EACCES', stack: 'Error: EACCES\n    at rename' },
      fields: { job: '7b02', attempt: 2 },
    })
    expect(text).toBe(
      [
        '2026-12-11T13:03:22.418Z ERROR jobs #12   Job 7b02 failed',
        '    job: 7b02',
        '    attempt: 2',
        '    Error: EACCES',
        '        at rename',
      ].join('\n'),
    )
  })
})
