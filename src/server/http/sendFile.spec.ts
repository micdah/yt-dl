import { describe, expect, it } from 'vitest'
import { parseRange } from './sendFile.ts'

describe('parseRange', () => {
  it.each([
    [null, null],
    ['bytes=0-99', { start: 0, end: 99 }],
    ['bytes=100-', { start: 100, end: 999 }],
    ['bytes=-100', { start: 900, end: 999 }],
    ['bytes=900-5000', { start: 900, end: 999 }],
    ['bytes=1000-', 'invalid'],
    ['bytes=5-1', 'invalid'],
    ['bytes=-', 'invalid'],
    ['bytes=0-1,5-6', null],
    ['items=0-1', null],
  ])('%j of 1000 bytes', (header, expected) => {
    expect(parseRange(header, 1000)).toEqual(expected)
  })
})
