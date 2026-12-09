import { describe, expect, it } from 'vitest'
import { compareVersions, shouldInstallBundled } from './version.ts'

describe('compareVersions', () => {
  it.each([
    ['2026.12.06', '2026.11.23', 1],
    ['2026.11.23', '2026.12.06', -1],
    ['2026.12.06', '2026.12.06', 0],
    ['2026.12.06.1', '2026.12.06', 1],
    ['2026.10.21', '2026.10.3', 1],
  ])('%s vs %s', (a, b, sign) => {
    expect(Math.sign(compareVersions(a, b))).toBe(sign)
  })
})

describe('shouldInstallBundled', () => {
  it('installs when there is no working copy or it is older', () => {
    expect(shouldInstallBundled(null, '2026.12.06')).toBe(true)
    expect(shouldInstallBundled('2026.11.23', '2026.12.06')).toBe(true)
  })

  it('keeps a working copy that is the same or newer', () => {
    expect(shouldInstallBundled('2026.12.06', '2026.12.06')).toBe(false)
    expect(shouldInstallBundled('2027.01.10', '2026.12.06')).toBe(false)
  })
})
