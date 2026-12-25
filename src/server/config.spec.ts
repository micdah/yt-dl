import { describe, expect, it } from 'vitest'
import { loadConfig } from './config.ts'

describe('loadConfig', () => {
  it.each([
    [undefined, false],
    ['', false],
    ['false', false],
    ['1', false],
    ['true', true],
    [' TRUE ', true],
  ])('converts to HEVC only when told to: %j', (value, expected) => {
    expect(loadConfig({ CONVERT_TO_HEVC: value }).convertToHevc).toBe(expected)
  })
})
