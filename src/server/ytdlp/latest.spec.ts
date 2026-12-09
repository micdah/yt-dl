import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchLatestYtdlpVersion } from './latest.ts'

const answer = (status: number, body: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  )

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fetchLatestYtdlpVersion', () => {
  it('returns the tag of the latest release', async () => {
    answer(200, { tag_name: '2027.01.15' })
    await expect(fetchLatestYtdlpVersion()).resolves.toBe('2027.01.15')
  })

  it('rejects an error response', async () => {
    answer(403, { message: 'API rate limit exceeded' })
    await expect(fetchLatestYtdlpVersion()).rejects.toThrow('GitHub answered 403')
  })

  it('rejects a tag that is not a yt-dlp version', async () => {
    answer(200, { tag_name: 'nightly' })
    await expect(fetchLatestYtdlpVersion()).rejects.toThrow('unexpected release tag')
  })
})
