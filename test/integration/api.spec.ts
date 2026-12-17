import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase } from '../../src/server/db.ts'
import { createApp } from '../../src/server/http/app.ts'
import { JobManager } from '../../src/server/jobs/manager.ts'
import { SignInFailures } from '../../src/server/jobs/signInFailures.ts'
import { Library } from '../../src/server/library/library.ts'
import { type LogLine, parseLine } from '../../src/server/logging/files.ts'
import { createLogger, type ServerLogger, silentLogger } from '../../src/server/logging/logger.ts'
import { YtdlpBinary } from '../../src/server/ytdlp/binary.ts'
import { createYtdlp } from '../../src/server/ytdlp/client.ts'
import type {
  Job,
  JobsResponse,
  LibraryResponse,
  LogsResponse,
} from '../../src/shared/schemas/index.ts'
import { createFakeMedia } from '../support/fakeMedia.ts'
import { FAKE_YTDLP } from '../support/fakeYtdlp.ts'
import { withResponseChecks } from '../support/schemas.ts'
import { createTempDirs, type TempDirs } from '../support/tempDirs.ts'

let dirs: TempDirs
let jobs: JobManager
let app: ReturnType<typeof createApp>
let dependencies: () => Parameters<typeof createApp>[0]

beforeEach(async () => {
  dirs = await createTempDirs()
  const db = openDatabase(':memory:', silentLogger)
  const ytdlp = createYtdlp({
    log: silentLogger,
    binary: FAKE_YTDLP,
    cookiesFile: join(dirs.config, 'cookies.txt'),
    tmpDir: join(dirs.config, 'tmp'),
    killGraceMs: 500,
  })
  const library = new Library({
    log: silentLogger,
    downloadsDir: dirs.downloads,
    thumbsDir: dirs.thumbs,
    db,
    media: createFakeMedia(),
  })
  const signInFailures = new SignInFailures({ db, cookiesFile: join(dirs.config, 'cookies.txt') })
  jobs = new JobManager({
    log: silentLogger,
    db,
    ytdlp,
    library,
    signInFailures,
    incompleteDir: dirs.incomplete,
    maxConcurrent: 2,
    doneVisibleMs: 60_000,
  })
  await jobs.start(Promise.resolve())
  const ytdlpBinary = new YtdlpBinary({
    log: silentLogger,
    bundled: FAKE_YTDLP,
    working: FAKE_YTDLP,
    db,
    fetchLatestVersion: async () => '2027.01.15',
  })
  await ytdlpBinary.install()
  dependencies = () => ({ jobs, library, ytdlp, signInFailures, ytdlpBinary, log: silentLogger })
  app = withResponseChecks(createApp(dependencies()))
})
afterEach(async () => {
  await jobs.shutdown()
  await dirs.cleanup()
})

const json = (body: unknown) => ({
  method: 'POST',
  body: JSON.stringify(body),
  headers: { 'content-type': 'application/json' },
})
const fileUrl = (name: string, rest = '') => `/api/library/${encodeURIComponent(name)}${rest}`

async function listJobs(): Promise<JobsResponse> {
  return (await app.request('/api/jobs')).json() as Promise<JobsResponse>
}

describe('downloads over HTTP', () => {
  it('downloads a video into the library and bumps libraryRev', async () => {
    const before = await listJobs()
    const created = await app.request('/api/jobs', json({ url: 'https://youtu.be/abc123' }))
    expect(created.status).toBe(201)
    const job = (await created.json()) as Job
    expect(job.state).toBe('queued')

    await vi.waitFor(
      async () => expect((await listJobs()).jobs.find((j) => j.id === job.id)?.state).toBe('done'),
      { timeout: 5_000 },
    )
    const after = await listJobs()
    expect(after.libraryRev).toBeGreaterThan(before.libraryRev)

    const library = (await (await app.request('/api/library')).json()) as LibraryResponse
    expect(library.files.map(({ folder, name }) => ({ folder, name }))).toEqual([
      { folder: 'Fake Uploader', name: 'Fake Uploader - Title of abc123 [abc123].mp4' },
    ])
    expect(library.libraryRev).toBe(after.libraryRev)
  })

  it('rejects bad requests with contract error codes', async () => {
    const cases = [
      [await app.request('/api/jobs', json({ url: 'nope' })), 400, 'invalid_url'],
      [
        await app.request('/api/jobs', json({ url: 'https://youtu.be/x', customName: '..' })),
        400,
        'invalid_name',
      ],
      [await app.request('/api/jobs', json({ url: 42 })), 400, 'invalid_request'],
      [
        await app.request('/api/jobs', json({ url: 'https://youtu.be/x', folder: ' . ' })),
        400,
        'invalid_name',
      ],
      [
        await app.request('/api/jobs', json({ url: 'https://youtu.be/x', folder: 7 })),
        400,
        'invalid_request',
      ],
      [
        await app.request('/api/jobs', { method: 'POST', body: 'not json' }),
        400,
        'invalid_request',
      ],
      [
        await app.request('/api/jobs', {
          method: 'POST',
          body: '{"url":',
          headers: { 'content-type': 'application/json' },
        }),
        400,
        'invalid_request',
      ],
      [
        await app.request('/api/jobs', json({ url: `https://x.example/${'a'.repeat(20_000)}` })),
        400,
        'invalid_request',
      ],
      [await app.request('/api/jobs', json([])), 400, 'invalid_request'],
      [await app.request('/api/jobs/nope/retry', { method: 'POST' }), 404, 'not_found'],
      [await app.request('/api/nothing'), 404, 'not_found'],
    ] as const
    for (const [response, status, code] of cases) {
      expect(response.status).toBe(status)
      expect(((await response.json()) as { error: { code: string } }).error.code).toBe(code)
    }
  })

  it('cancels a running download and cleans up', async () => {
    const job = (await (
      await app.request('/api/jobs', json({ url: 'https://youtu.be/hang1' }))
    ).json()) as Job
    await vi.waitFor(async () => expect((await listJobs()).jobs[0]?.state).toBe('downloading'), {
      timeout: 5_000,
    })
    const cancelled = await app.request(`/api/jobs/${job.id}/cancel`, { method: 'POST' })
    expect(cancelled.status).toBe(202)
    await vi.waitFor(async () => expect((await listJobs()).jobs).toEqual([]), { timeout: 5_000 })
    expect(await readdir(dirs.incomplete)).toEqual([])
  })
})

describe('probe over HTTP', () => {
  it('returns the suggested name and suffix', async () => {
    const response = await app.request('/api/probe', json({ url: 'https://youtu.be/abc123' }))
    expect(await response.json()).toEqual({
      kind: 'video',
      videoId: 'abc123',
      title: 'Title of abc123',
      uploader: 'Fake Uploader',
      durationSec: 123,
      thumbnailUrl: 'https://img.example/abc123.jpg',
      suggestedName: 'Fake Uploader - Title of abc123',
      suffix: ' [abc123].mp4',
      suggestedFolder: 'Fake Uploader',
      existingFile: null,
    })
  })

  it('reports a video that is already in the library, in a folder or the root', async () => {
    await mkdir(join(dirs.downloads, 'Archive'))
    await writeFile(join(dirs.downloads, 'Archive', 'Mine [abc123].mp4'), 'x')
    const inFolder = await app.request('/api/probe', json({ url: 'https://youtu.be/abc123' }))
    expect(await inFolder.json()).toMatchObject({
      existingFile: { folder: 'Archive', name: 'Mine [abc123].mp4' },
    })

    await writeFile(join(dirs.downloads, 'Root [def456].mp4'), 'x')
    const inRoot = await app.request('/api/probe', json({ url: 'https://youtu.be/def456' }))
    expect(await inRoot.json()).toMatchObject({
      existingFile: { folder: null, name: 'Root [def456].mp4' },
    })
  })

  it("lists a playlist's videos with names, library matches and unavailable ones, without hidden ones", async () => {
    await writeFile(join(dirs.downloads, 'Have it [PL1b].mp4'), 'x')
    const response = await app.request(
      '/api/probe',
      json({ url: 'https://www.youtube.com/playlist?list=PL1' }),
    )
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body).toMatchObject({
      kind: 'playlist',
      playlistId: 'PL1',
      title: 'Playlist PL1',
      uploader: 'List Owner',
      linkable: false,
      suggestedFolder: 'Playlist PL1',
    })
    expect(body.entries).toEqual([
      {
        videoId: 'PL1a',
        url: 'https://www.youtube.com/watch?v=PL1a',
        title: 'First of PL1',
        uploader: 'Entry Uploader',
        durationSec: 60,
        thumbnailUrl: 'https://img.example/PL1a.jpg',
        suggestedName: 'Entry Uploader - First of PL1',
        suffix: ' [PL1a].mp4',
        suggestedFolder: 'Entry Uploader',
        existingFile: null,
        unavailable: null,
      },
      expect.objectContaining({
        videoId: 'PL1b',
        existingFile: { folder: null, name: 'Have it [PL1b].mp4' },
      }),
      expect.objectContaining({ videoId: 'PL1m', unavailable: 'Members only' }),
    ])
  })

  it('marks a video whose download needed sign-in as unavailable', async () => {
    const created = await app.request(
      '/api/jobs',
      json({ url: 'https://www.youtube.com/watch?v=PLsignin1a' }),
    )
    const job = (await created.json()) as Job
    await vi.waitFor(
      async () =>
        expect((await listJobs()).jobs.find((j) => j.id === job.id)?.state).toBe('failed'),
      { timeout: 5_000 },
    )
    const response = await app.request(
      '/api/probe',
      json({ url: 'https://www.youtube.com/playlist?list=PLsignin1' }),
    )
    const body = await response.json()
    expect(
      body.entries.map(({ videoId, unavailable }: Record<string, unknown>) => [
        videoId,
        unavailable,
      ]),
    ).toEqual([
      ['PLsignin1a', 'Age-restricted'],
      ['PLsignin1b', null],
      ['PLsignin1m', 'Members only'],
    ])
  })

  it("names a channel tab's videos after the channel", async () => {
    const response = await app.request(
      '/api/probe',
      json({ url: 'https://www.youtube.com/@fake/videos' }),
    )
    const body = await response.json()
    expect(body.entries[0]).toMatchObject({
      uploader: 'List Owner',
      suggestedName: 'List Owner - First of UCfake',
    })
  })

  it('maps lists of lists and unreadable URLs to 422', async () => {
    const channel = await app.request('/api/probe', json({ url: 'https://www.youtube.com/@fake' }))
    expect(channel.status).toBe(422)
    expect(await channel.json()).toMatchObject({ error: { code: 'unsupported' } })

    const failed = await app.request('/api/probe', json({ url: 'https://youtu.be/probefail' }))
    expect(failed.status).toBe(422)
    expect(await failed.json()).toMatchObject({
      error: { code: 'probe_failed', message: 'ERROR: [fake] probefail: Video unavailable' },
    })
  })
})

describe('batch downloads over HTTP', () => {
  it("queues a playlist's picked videos and skips one already in the library", async () => {
    await writeFile(join(dirs.downloads, 'Have it [PL1b].mp4'), 'x')
    const response = await app.request(
      '/api/jobs/batch',
      json({
        playlistTitle: 'Playlist PL1',
        jobs: [
          { url: 'https://www.youtube.com/watch?v=PL1a', customName: 'Renamed', folder: 'Mix' },
          { url: 'https://www.youtube.com/watch?v=PL1b', folder: 'Mix' },
        ],
      }),
    )
    expect(response.status).toBe(201)
    const { jobs: created } = (await response.json()) as { jobs: Job[] }
    expect(created.map((job) => job.playlistTitle)).toEqual(['Playlist PL1', 'Playlist PL1'])

    await vi.waitFor(
      async () =>
        expect((await listJobs()).jobs.map((job) => [job.state, job.folder, job.fileName])).toEqual(
          [
            ['done', 'Mix', 'Renamed [PL1a].mp4'],
            ['skipped', null, 'Have it [PL1b].mp4'],
          ],
        ),
      { timeout: 5_000 },
    )
  })

  it('suggests a linked folder for a YouTube playlist, and lists its new videos to queue', async () => {
    const id = 'PLfakeLinked01'
    const probe = async () =>
      (await (
        await app.request(
          '/api/probe',
          json({ url: `https://www.youtube.com/playlist?list=${id}` }),
        )
      ).json()) as { linkable: boolean; suggestedFolder: string }
    expect(await probe()).toMatchObject({
      linkable: true,
      suggestedFolder: `Playlist ${id} [${id}]`,
    })

    await mkdir(join(dirs.downloads, `Renamed [${id}]`))
    expect((await probe()).suggestedFolder).toBe(`Renamed [${id}]`)

    const folder = `Renamed [${id}]`
    const check = await app.request(`/api/folders/${encodeURIComponent(folder)}/check`, {
      method: 'POST',
    })
    expect(check.status).toBe(200)
    const preview = (await check.json()) as { title: string; entries: { url: string }[] }
    expect(preview).toMatchObject({
      title: `Playlist ${id}`,
      inLibrary: 0,
      pending: 0,
      unavailable: 1,
    })
    expect(preview.entries).toHaveLength(2)
    expect((await listJobs()).jobs).toEqual([])

    const queued = await app.request(
      '/api/jobs/batch',
      json({
        playlistTitle: preview.title,
        jobs: preview.entries.map((entry) => ({ url: entry.url, folder })),
      }),
    )
    expect(queued.status).toBe(201)
    await vi.waitFor(
      async () => expect(await readdir(join(dirs.downloads, `Renamed [${id}]`))).toHaveLength(2),
      { timeout: 5_000 },
    )

    const notLinked = await app.request('/api/folders/Nope/check', { method: 'POST' })
    expect(notLinked.status).toBe(404)
  })

  it('rejects a batch with contract error codes, naming the bad item', async () => {
    const cases = [
      [{ jobs: [{ url: 'https://youtu.be/a' }, { url: 'nope' }] }, 'invalid_url', 'Video 2: '],
      [{ jobs: [{ url: 'https://youtu.be/a', customName: '..' }] }, 'invalid_name', 'Video 1: '],
      [{ jobs: ['https://youtu.be/a'] }, 'invalid_request', 'Video 1: '],
      [{ jobs: [{ url: 'https://youtu.be/a', folder: '..' }] }, 'invalid_name', 'Video 1: '],
      [{ playlistTitle: 7, jobs: [{ url: 'https://youtu.be/a' }] }, 'invalid_request', ''],
      [{ jobs: 'nope' }, 'invalid_request', ''],
      [{ jobs: [] }, 'invalid_request', ''],
      [{ jobs: [{ url: 7 }] }, 'invalid_request', 'Video 1: '],
    ] as const
    for (const [body, code, prefix] of cases) {
      const response = await app.request('/api/jobs/batch', json(body))
      expect(response.status).toBe(400)
      const { error } = (await response.json()) as { error: { code: string; message: string } }
      expect(error.code).toBe(code)
      expect(error.message.startsWith(prefix)).toBe(true)
    }
    expect((await listJobs()).jobs).toEqual([])
  })

  it('accepts batches larger than the usual body limit, up to its own', async () => {
    const many = Array.from({ length: 200 }, (_, index) => ({
      url: `https://www.youtube.com/watch?v=v${index}`,
      customName: `A fairly long custom name for video number ${index}`,
    }))
    const batch = await app.request('/api/jobs/batch', json({ jobs: many }))
    expect(batch.status).toBe(201)

    const huge = await app.request(
      '/api/jobs/batch',
      json({ jobs: [{ url: `https://x.example/${'a'.repeat(600_000)}` }] }),
    )
    expect(huge.status).toBe(400)
    expect(await huge.json()).toMatchObject({ error: { code: 'invalid_request' } })

    const tooMany = await app.request(
      '/api/jobs/batch',
      json({ jobs: Array.from({ length: 1001 }, () => ({ url: 'https://youtu.be/x' })) }),
    )
    expect(tooMany.status).toBe(400)
  })
})

describe('library over HTTP', () => {
  const NAME = 'Clip #1 100% [id1].mp4'

  beforeEach(() => writeFile(join(dirs.downloads, NAME), '0123456789'))

  it('streams files with ranges and as attachments', async () => {
    const whole = await app.request(fileUrl(NAME, '/file'))
    expect(whole.status).toBe(200)
    expect(whole.headers.get('content-type')).toBe('video/mp4')
    expect(await whole.text()).toBe('0123456789')

    const part = await app.request(fileUrl(NAME, '/file'), { headers: { range: 'bytes=2-4' } })
    expect(part.status).toBe(206)
    expect(part.headers.get('content-range')).toBe('bytes 2-4/10')
    expect(await part.text()).toBe('234')

    const attachment = await app.request(fileUrl(NAME, '/file?download=1'))
    expect(attachment.headers.get('content-disposition')).toBe(
      `attachment; filename="${NAME}"; filename*=UTF-8''Clip%20%231%20100%25%20%5Bid1%5D.mp4`,
    )
  })

  it('answers HEAD with headers only, ignores other range units, and rejects bad ranges', async () => {
    const head = await app.request(fileUrl(NAME, '/file'), { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(head.headers.get('content-length')).toBe('10')
    expect(await head.text()).toBe('')

    const otherUnit = await app.request(fileUrl(NAME, '/file'), { headers: { range: 'items=0-1' } })
    expect(otherUnit.status).toBe(200)

    const unsatisfiable = await app.request(fileUrl(NAME, '/file'), {
      headers: { range: 'bytes=50-60' },
    })
    expect(unsatisfiable.status).toBe(416)
    expect(unsatisfiable.headers.get('content-range')).toBe('bytes */10')
  })

  it('compresses JSON but never media', async () => {
    const gzip = { headers: { 'accept-encoding': 'gzip' } }
    expect((await app.request('/api/library', gzip)).headers.get('content-encoding')).toBe('gzip')
    const media = await app.request(fileUrl(NAME, '/file'), {
      headers: { 'accept-encoding': 'gzip', range: 'bytes=0-4' },
    })
    expect(media.headers.get('content-encoding')).toBeNull()
    expect(await media.text()).toBe('01234')
  })

  it('encodes download names safely, with an ASCII fallback', async () => {
    await writeFile(join(dirs.downloads, "Don't (stop) ø.mp4"), 'x')
    const response = await app.request(fileUrl("Don't (stop) ø.mp4", '/file?download=1'))
    expect(response.headers.get('content-disposition')).toBe(
      `attachment; filename="Don't (stop) _.mp4"; filename*=UTF-8''Don%27t%20%28stop%29%20%C3%B8.mp4`,
    )
  })

  it('serves generated thumbnails and refuses unsafe names', async () => {
    await app.request('/api/library')
    const thumbnail = await app.request(fileUrl(NAME, '/thumbnail'))
    expect(thumbnail.status).toBe(200)
    expect(thumbnail.headers.get('content-type')).toBe('image/jpeg')
    expect(thumbnail.headers.get('cache-control')).toContain('immutable')

    expect((await app.request(fileUrl('../config/yt-dl.db', '/file'))).status).toBe(404)
    expect((await app.request(fileUrl('.incomplete', '/file'))).status).toBe(404)
  })

  it('renames and deletes', async () => {
    await writeFile(join(dirs.downloads, 'Other [id1].mp4'), 'x')
    const conflict = await app.request(fileUrl(NAME), {
      method: 'PATCH',
      body: JSON.stringify({ baseName: 'other' }),
      headers: { 'content-type': 'application/json' },
    })
    expect(conflict.status).toBe(409)

    const renamed = await app.request(fileUrl(NAME), {
      method: 'PATCH',
      body: JSON.stringify({ baseName: 'Clip one' }),
      headers: { 'content-type': 'application/json' },
    })
    expect(await renamed.json()).toMatchObject({ name: 'Clip one [id1].mp4' })

    expect((await app.request(fileUrl('Clip one [id1].mp4'), { method: 'DELETE' })).status).toBe(
      204,
    )
    expect((await readdir(dirs.downloads)).sort()).toEqual(['.incomplete', 'Other [id1].mp4'])
  })
})

describe('yt-dlp status over HTTP', () => {
  it('reports the version and whether a newer release exists', async () => {
    const response = await app.request('/api/ytdlp')
    expect(await response.json()).toEqual({
      version: '2026.12.06',
      latestVersion: '2027.01.15',
      updateAvailable: true,
      updating: false,
      lastUpdate: null,
    })
  })
})

describe('API documentation', () => {
  it('serves the OpenAPI document for every route, and Swagger UI', async () => {
    const document = (await (await app.request('/api/openapi.json')).json()) as {
      openapi: string
      paths: Record<string, Record<string, unknown>>
    }
    expect(document.openapi).toBe('3.1.0')
    expect(Object.keys(document.paths)).toEqual(
      expect.arrayContaining(['/api/jobs', '/api/probe', '/api/library/{name}/file', '/api/ytdlp']),
    )
    expect(Object.keys(document.paths['/api/folders/{folder}'] ?? {}).sort()).toEqual([
      'delete',
      'patch',
    ])

    const ui = await app.request('/api/docs')
    expect(ui.status).toBe(200)
    expect(await ui.text()).toContain('url: "openapi.json"')
  })
})

describe('web app', () => {
  it('serves the UI with revalidated HTML, immutable assets and 404 for unknown paths', async () => {
    const webDir = join(dirs.root, 'web')
    await mkdir(join(webDir, 'assets'), { recursive: true })
    await writeFile(join(webDir, 'index.html'), '<!doctype html><title>yt-dl</title>')
    await writeFile(join(webDir, 'assets', 'index-abc.js'), 'console.log(1)')
    const web = withResponseChecks(createApp({ ...dependencies(), webDir }))

    const index = await web.request('/')
    expect(index.status).toBe(200)
    expect(index.headers.get('cache-control')).toBe('no-cache')
    const asset = await web.request('/assets/index-abc.js')
    expect(asset.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect((await web.request('/assets/index-old.js')).status).toBe(404)
  })
})

describe('folders over HTTP', () => {
  const NAME = 'Clip [id1].mp4'
  const request = (path: string, method: string, body?: unknown) =>
    app.request(path, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: { 'content-type': 'application/json' },
    })
  const inFolder = (folder: string, rest = '') =>
    fileUrl(NAME, `${rest}?folder=${encodeURIComponent(folder)}`)

  beforeEach(async () => {
    await mkdir(join(dirs.downloads, 'Blender Studio'))
    await writeFile(join(dirs.downloads, 'Blender Studio', NAME), '0123456789')
  })

  it('lists folders, and files with their folder', async () => {
    await mkdir(join(dirs.downloads, 'Empty'))
    const { folders } = (await (await app.request('/api/folders')).json()) as {
      folders: { name: string; empty: boolean }[]
    }
    expect(folders.sort((a, b) => a.name.localeCompare(b.name))).toEqual([
      { name: 'Blender Studio', empty: false },
      { name: 'Empty', empty: true },
    ])
    const library = (await (await app.request('/api/library')).json()) as LibraryResponse
    expect(library.files[0]).toMatchObject({ folder: 'Blender Studio', name: NAME })
    expect(
      (await app.request(library.files[0]?.thumbnailUrl.replace(/^api/, '/api') ?? '')).status,
    ).toBe(200)
  })

  it('streams, renames and deletes a file named by ?folder=', async () => {
    const file = await app.request(inFolder('Blender Studio', '/file'))
    expect(await file.text()).toBe('0123456789')
    expect((await app.request(fileUrl(NAME, '/file'))).status).toBe(404)

    const renamed = await request(inFolder('Blender Studio'), 'PATCH', { baseName: 'Clip one' })
    expect(await renamed.json()).toMatchObject({
      folder: 'Blender Studio',
      name: 'Clip one [id1].mp4',
    })
    const deleted = await request(
      `${fileUrl('Clip one [id1].mp4')}?folder=${encodeURIComponent('Blender Studio')}`,
      'DELETE',
    )
    expect(deleted.status).toBe(204)
    expect(await readdir(join(dirs.downloads, 'Blender Studio'))).toEqual([])
  })

  it('moves a file to a new folder and back to the root, rejecting clashes', async () => {
    const moved = await request(inFolder('Blender Studio', '/move'), 'POST', { folder: 'Shorts' })
    expect(moved.status).toBe(200)
    expect(await moved.json()).toMatchObject({ folder: 'Shorts', name: NAME })

    await writeFile(join(dirs.downloads, NAME), 'x')
    const clash = await request(inFolder('Shorts', '/move'), 'POST', { folder: null })
    expect(clash.status).toBe(409)

    const bad = await request(inFolder('Shorts', '/move'), 'POST', { folder: 3 })
    expect(bad.status).toBe(400)
  })

  it('creates, renames and deletes folders with contract error codes', async () => {
    const created = await request('/api/folders', 'POST', { name: 'Music' })
    expect(created.status).toBe(201)
    expect(await created.json()).toEqual({ name: 'Music', empty: true })
    expect((await request('/api/folders', 'POST', { name: 'music' })).status).toBe(409)
    expect((await request('/api/folders', 'POST', { name: '..' })).status).toBe(400)

    const renamed = await request('/api/folders/Music', 'PATCH', { name: 'Songs' })
    expect(await renamed.json()).toEqual({ name: 'Songs', empty: true })
    expect((await request('/api/folders/Songs', 'PATCH', { name: 'blender studio' })).status).toBe(
      409,
    )

    expect(
      (await request(`/api/folders/${encodeURIComponent('Blender Studio')}`, 'DELETE')).status,
    ).toBe(409)
    expect((await request('/api/folders/Songs', 'DELETE')).status).toBe(204)
    expect((await request('/api/folders/Songs', 'DELETE')).status).toBe(404)
  })

  it('explains a body that is not an object, and a repeated query parameter', async () => {
    const notObject = await app.request('/api/jobs', json([]))
    expect(await notObject.json()).toEqual({
      error: { code: 'invalid_request', message: 'Expected a JSON object.' },
    })
    const repeated = await app.request(`${fileUrl(NAME, '/thumbnail')}?folder=a&folder=b`)
    expect(repeated.status).toBe(400)
    expect(await repeated.json()).toEqual({
      error: { code: 'invalid_request', message: '"folder" must be text.' },
    })
  })

  it('refuses unsafe folders with 404', async () => {
    for (const folder of ['..', '.incomplete', '../config', '']) {
      expect((await app.request(inFolder(folder, '/file'))).status).toBe(404)
    }
    expect((await request('/api/folders/.incomplete', 'DELETE')).status).toBe(404)
    expect(
      (await request(`/api/folders/${encodeURIComponent('..')}`, 'PATCH', { name: 'x' })).status,
    ).toBe(404)
  })
})

// @hono/structured-logger is tested upstream against Hono 4; these pin down its hook order,
// c.error and the final status under Hono 5.
describe('server log over HTTP', () => {
  let server: ServerLogger

  const withLogging = () =>
    createApp({
      ...dependencies(),
      log: server.logger.child({ area: 'http' }),
      logs: {
        source: { dir: dirs.logs, recent: server.recent, newestSeq: server.newestSeq },
        debug: true,
      },
    })

  beforeEach(() => {
    server = createLogger({ dir: dirs.logs, level: 'debug', stdout: false })
    app = withResponseChecks(withLogging())
  })
  afterEach(() => server.close())

  const httpLines = (): LogLine[] =>
    server.recent
      .lines()
      .map((text) => parseLine(text.trim()))
      .filter((line): line is LogLine => line?.area === 'http')

  it("logs a call's start and end with the same request number and its result", async () => {
    await app.request('/api/probe', json({ url: 'https://youtu.be/abc123' }))
    const [start, end] = httpLines()
    expect(start).toMatchObject({ level: 30, msg: 'POST /api/probe' })
    expect(end).toMatchObject({ level: 30, req: start?.req })
    expect(end?.msg).toMatch(/^POST \/api\/probe -> 200 in \d+ ms: video "Title of abc123"$/)
  })

  it('logs polled routes at debug level', async () => {
    await app.request('/api/jobs')
    expect(httpLines().map((line) => [line.level, line.msg.split(' -> ')[0]])).toEqual([
      [20, 'GET /api/jobs'],
      [20, 'GET /api/jobs'],
    ])
  })

  it('logs a refused call as a warning with its error code', async () => {
    await app.request('/api/jobs/missing', { method: 'DELETE' })
    const end = httpLines().at(-1)
    expect(end).toMatchObject({ level: 40, code: 'not_found' })
    expect(end?.msg).toMatch(/^DELETE \/api\/jobs\/missing -> 404 in \d+ ms: Download not found\.$/)
  })

  it('logs malformed JSON as a warning', async () => {
    await app.request('/api/jobs', {
      method: 'POST',
      body: 'nope',
      headers: { 'content-type': 'application/json' },
    })
    expect(httpLines().at(-1)).toMatchObject({ level: 40 })
    expect(httpLines().at(-1)?.msg).toMatch(/^POST \/api\/jobs -> 400 /)
  })

  it('logs an unexpected error once, as an error with its stack', async () => {
    vi.spyOn(jobs, 'create').mockImplementation(() => {
      throw new Error('boom')
    })
    // 500 is not part of the documented contract, so this skips the response checks.
    const response = await withLogging().request('/api/jobs', json({ url: 'https://youtu.be/a' }))
    expect(response.status).toBe(500)
    const errors = httpLines().filter((line) => line.level === 50)
    expect(errors).toHaveLength(1)
    expect(errors[0]?.msg).toMatch(/^POST \/api\/jobs -> 500 in \d+ ms: boom$/)
    expect(errors[0]?.err).toMatchObject({ stack: expect.stringContaining('Error: boom') })
  })

  it('pages back through the log and polls for new entries', async () => {
    for (const id of ['a', 'b', 'c']) {
      await app.request(`/api/jobs/${id}`, { method: 'DELETE' })
    }
    const read = async (query: string) =>
      (await (await app.request(`/api/logs?${query}`)).json()) as LogsResponse

    const latest = await read('minLevel=warn&limit=2')
    expect(latest.entries.map((entry) => entry.msg.split(' -> ')[0])).toEqual([
      'DELETE /api/jobs/b',
      'DELETE /api/jobs/c',
    ])
    expect(latest.entries[0]).toMatchObject({
      level: 'warn',
      area: 'http',
      fields: { code: 'not_found' },
    })
    expect(latest.debug).toBe(true)
    expect(latest.older).not.toBeNull()

    const older = await read(`minLevel=warn&limit=2&before=${latest.older}`)
    expect(older.entries.map((entry) => entry.msg.split(' -> ')[0])).toEqual(['DELETE /api/jobs/a'])
    expect(older.older).toBeNull()

    const quiet = await read(`minLevel=warn&after=${latest.newer}`)
    expect(quiet.entries).toEqual([])
    await app.request('/api/jobs/d', { method: 'DELETE' })
    const polled = await read(`minLevel=warn&after=${quiet.newer}`)
    expect(polled.entries.map((entry) => entry.msg.split(' -> ')[0])).toEqual([
      'DELETE /api/jobs/d',
    ])
  })

  it('rejects invalid queries', async () => {
    for (const query of ['after=1&before=2', 'minLevel=loud', 'limit=0', 'limit=501', 'after=x']) {
      expect((await app.request(`/api/logs?${query}`)).status, query).toBe(400)
    }
  })
})
