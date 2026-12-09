import { describe, expect, it } from 'vitest'
import { createHttpClient } from './client.ts'

describe('createHttpClient', () => {
  it('builds relative URLs, so the app works under a reverse-proxy path prefix', () => {
    const client = createHttpClient()
    expect(client.fileUrl('Clip #1 [id].mp4')).toBe('api/library/Clip%20%231%20%5Bid%5D.mp4/file')
    expect(client.fileUrl('a.mp4', { download: true })).toBe('api/library/a.mp4/file?download=1')
  })
})
