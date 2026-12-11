import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, createHttpClient } from './client.ts'

const AWKWARD = 'a b#c?d%e/f　Ｆｕｌｌ [id].mp4'

function stubFetch(response: () => Response = () => Response.json({})) {
  const calls: { url: string; init?: RequestInit }[] = []
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), init })
    return response()
  })
  return calls
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('createHttpClient', () => {
  it('builds relative URLs, so the app works under a reverse-proxy path prefix', () => {
    const client = createHttpClient()
    expect(client.fileUrl({ folder: null, name: 'Clip #1 [id].mp4' })).toBe(
      'api/library/Clip%20%231%20%5Bid%5D.mp4/file',
    )
    expect(client.fileUrl({ folder: null, name: 'a.mp4' }, { download: true })).toBe(
      'api/library/a.mp4/file?download=1',
    )
  })

  it('names the folder of a file in a query parameter', () => {
    const client = createHttpClient()
    expect(client.fileUrl({ folder: 'Rock & roll #1', name: 'a.mp4' }, { download: true })).toBe(
      'api/library/a.mp4/file?download=1&folder=Rock%20%26%20roll%20%231',
    )
  })

  it('encodes path parameters and sends query spaces as %20', async () => {
    const calls = stubFetch()
    const client = createHttpClient()
    await client.renameFile({ folder: 'Rock + roll #1', name: AWKWARD }, 'New')
    await client.deleteFolder('My / folder?')
    expect(calls.map((call) => call.url)).toEqual([
      `api/library/${encodeURIComponent(AWKWARD)}?folder=Rock%20%2B%20roll%20%231`,
      `api/folders/${encodeURIComponent('My / folder?')}`,
    ])
    expect(calls[0]?.init).toMatchObject({ method: 'PATCH', body: '{"baseName":"New"}' })
    // The server rejects bodies without a JSON content type.
    expect(new Headers(calls[0]?.init?.headers).get('content-type')).toBe('application/json')
  })

  it('omits the folder for a file in the root', async () => {
    const calls = stubFetch()
    await createHttpClient().moveFile({ folder: null, name: 'a.mp4' }, 'Shorts')
    expect(calls[0]?.url).toBe('api/library/a.mp4/move')
    expect(calls[0]?.init).toMatchObject({ method: 'POST', body: '{"folder":"Shorts"}' })
  })

  it('throws the error envelope as an ApiError, and reads 204 as nothing', async () => {
    stubFetch(() =>
      Response.json({ error: { code: 'conflict', message: 'Taken.' } }, { status: 409 }),
    )
    const failure = createHttpClient().createFolder('Music')
    await expect(failure).rejects.toBeInstanceOf(ApiError)
    await expect(failure).rejects.toMatchObject({
      code: 'conflict',
      message: 'Taken.',
      status: 409,
    })

    stubFetch(() => new Response(null, { status: 204 }))
    await expect(createHttpClient().dismissJob('id')).resolves.toBeUndefined()
  })
})
