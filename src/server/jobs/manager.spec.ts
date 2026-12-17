import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import pino from 'pino'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakeMedia } from '../../../test/support/fakeMedia.ts'
import { FAKE_YTDLP } from '../../../test/support/fakeYtdlp.ts'
import { createTempDirs, type TempDirs } from '../../../test/support/tempDirs.ts'
import { MAX_BATCH_JOBS } from '../../shared/constants.ts'
import type { Job, JobState } from '../../shared/schemas/index.ts'
import { openDatabase } from '../db.ts'
import { Library } from '../library/library.ts'
import { silentLogger } from '../logging/logger.ts'
import { createYtdlp } from '../ytdlp/client.ts'
import type { EntryInfo } from '../ytdlp/probe.ts'
import { JobManager } from './manager.ts'
import { SignInFailures } from './signInFailures.ts'

let dirs: TempDirs
let db: DatabaseSync
let manager: JobManager

const VIDEO = 'https://www.youtube.com/watch?v=abc123'
const SLOW = 'https://www.youtube.com/watch?v=slow1'

function createManager(maxConcurrent = 3) {
  const library = new Library({
    log: silentLogger,
    downloadsDir: dirs.downloads,
    thumbsDir: dirs.thumbs,
    db,
    media: createFakeMedia(),
  })
  const ytdlp = createYtdlp({
    log: silentLogger,
    binary: FAKE_YTDLP,
    cookiesFile: join(dirs.config, 'cookies.txt'),
    tmpDir: join(dirs.config, 'tmp'),
    killGraceMs: 500,
  })
  return new JobManager({
    log: silentLogger,
    db,
    ytdlp,
    library,
    incompleteDir: dirs.incomplete,
    signInFailures: signInFailures(),
    maxConcurrent,
    doneVisibleMs: 100,
    shutdownGraceMs: 2_000,
  })
}

const signInFailures = () =>
  new SignInFailures({ db, cookiesFile: join(dirs.config, 'cookies.txt') })

const job = (id: string): Job | undefined => manager.list().jobs.find((item) => item.id === id)
const waitForState = (id: string, state: JobState | 'removed') =>
  vi.waitFor(() => expect(job(id)?.state ?? 'removed').toBe(state), { timeout: 5_000 })

beforeEach(async () => {
  dirs = await createTempDirs()
  db = openDatabase(':memory:', silentLogger)
  manager = createManager()
})
afterEach(async () => {
  await manager.shutdown()
  await dirs.cleanup()
})

describe('JobManager downloads', () => {
  it('probes, downloads, finalises, then clears a finished job', async () => {
    await manager.start(Promise.resolve())
    const { id } = await manager.create({ url: VIDEO })

    await waitForState(id, 'done')
    expect(job(id)).toMatchObject({
      videoId: 'abc123',
      name: 'Fake Uploader - Title of abc123 [abc123]',
      folder: 'Fake Uploader',
      folderFromUploader: true,
      fileName: 'Fake Uploader - Title of abc123 [abc123].mp4',
      sourceUrl: VIDEO,
      progress: null,
    })
    expect(await readdir(join(dirs.downloads, 'Fake Uploader'))).toContain(
      'Fake Uploader - Title of abc123 [abc123].mp4',
    )
    expect(await readdir(dirs.incomplete)).toEqual([])

    await waitForState(id, 'removed')
  })

  it('uses a custom name, % and $ included, without yt-dlp expanding them', async () => {
    await manager.start(Promise.resolve())
    const { id } = await manager.create({ url: VIDEO, customName: '100% $HOME Bunny.mp4' })
    await waitForState(id, 'done')
    expect(job(id)?.fileName).toBe('100% $HOME Bunny [abc123].mp4')
  })

  it.each([
    [
      'https://www.youtube.com/playlist?list=PL1',
      'This is a playlist. Pick its videos in the form.',
    ],
    ['https://www.youtube.com/watch?v=live1', "Live streams aren't supported."],
    ['https://www.youtube.com/watch?v=probefail', 'ERROR: [fake] probefail: Video unavailable'],
    ['https://www.youtube.com/watch?v=dlfail', 'ERROR: [fake] dlfail: HTTP Error 403: Forbidden'],
  ])('fails %s with a readable reason and no leftovers', async (url, message) => {
    await manager.start(Promise.resolve())
    const { id } = await manager.create({ url })
    await waitForState(id, 'failed')
    expect(job(id)?.error).toBe(message)
    expect(await readdir(dirs.incomplete)).toEqual([])
  })

  it('skips a video already in the library, under any name, without downloading', async () => {
    const log = join(dirs.root, 'args.log')
    vi.stubEnv('FAKE_YTDLP_ARGS_LOG', log)
    await writeFile(join(dirs.downloads, 'Mine [abc123].mp4'), 'x')
    await manager.start(Promise.resolve())
    const { id } = await manager.create({ url: VIDEO })

    await waitForState(id, 'skipped')
    vi.unstubAllEnvs()
    expect(job(id)).toMatchObject({ fileName: 'Mine [abc123].mp4', progress: null })
    expect(job(id)?.finishedAt).not.toBeNull()
    expect((await readFile(log, 'utf8')).trim().split('\n')).toHaveLength(1)
    expect(await readdir(dirs.downloads)).toEqual(['.incomplete', 'Mine [abc123].mp4'])
    await waitForState(id, 'removed')
  })

  it('keeps one copy when the same video is queued twice', async () => {
    await manager.start(Promise.resolve())
    const first = await manager.create({ url: VIDEO })
    const second = await manager.create({ url: VIDEO, customName: 'Other name' })
    await vi.waitFor(
      () => {
        const states = [first.id, second.id].map((id) => job(id)?.state).sort()
        expect(states).toEqual(['done', 'skipped'])
      },
      { timeout: 5_000 },
    )
    const files = (await readdir(join(dirs.downloads, 'Fake Uploader'))).filter((name) =>
      name.endsWith('.mp4'),
    )
    expect(files).toHaveLength(1)
  })

  it('saves into a chosen folder, sanitised at once, or into the root', async () => {
    await manager.start(Promise.resolve())
    const chosen = await manager.create({ url: VIDEO, folder: ' My: clips ' })
    const root = await manager.create({
      url: 'https://www.youtube.com/watch?v=def456',
      folder: null,
    })
    expect(chosen).toMatchObject({ folder: 'My： clips', folderFromUploader: false })
    expect(root).toMatchObject({ folder: null, folderFromUploader: false })

    await waitForState(chosen.id, 'done')
    await waitForState(root.id, 'done')
    expect(job(root.id)?.folder).toBeNull()
    expect(await readdir(join(dirs.downloads, 'My： clips'))).toEqual([
      'Fake Uploader - Title of abc123 [abc123].mp4',
    ])
    expect(await readdir(dirs.downloads)).toContain('Fake Uploader - Title of def456 [def456].mp4')
  })

  it('saves into an existing folder that differs only by letter case', async () => {
    await mkdir(join(dirs.downloads, 'fake uploader'))
    await manager.start(Promise.resolve())
    const { id } = await manager.create({ url: VIDEO })
    await waitForState(id, 'done')
    expect(job(id)?.folder).toBe('fake uploader')
    expect(await readdir(dirs.downloads)).not.toContain('Fake Uploader')
  })

  it('rejects an empty folder, naming the video in a batch', async () => {
    await manager.start(new Promise(() => {}))
    await expect(manager.create({ url: VIDEO, folder: ' .. ' })).rejects.toThrow(
      expect.objectContaining({ code: 'invalid_name' }),
    )
    await expect(
      manager.createMany({
        jobs: [
          { url: VIDEO, folder: 'Fine' },
          { url: VIDEO, folder: '' },
        ],
      }),
    ).rejects.toThrow(
      expect.objectContaining({
        code: 'invalid_name',
        message: expect.stringMatching(/^Video 2: /),
      }),
    )
    expect(manager.list().jobs).toEqual([])
  })

  it('skips a video already in another folder, reporting where it is', async () => {
    await mkdir(join(dirs.downloads, 'Archive'))
    await writeFile(join(dirs.downloads, 'Archive', 'Old copy [abc123].mp4'), 'x')
    await manager.start(Promise.resolve())
    const { id } = await manager.create({ url: VIDEO, folder: 'Elsewhere' })
    await waitForState(id, 'skipped')
    expect(job(id)).toMatchObject({ folder: 'Archive', fileName: 'Old copy [abc123].mp4' })
    expect(await readdir(dirs.downloads)).not.toContain('Elsewhere')
  })

  it('picks the uploader’s folder again on retry, and keeps a chosen one', async () => {
    await manager.start(Promise.resolve())
    const derived = await manager.create({ url: 'https://www.youtube.com/watch?v=dlfail' })
    const chosen = await manager.create({
      url: 'https://www.youtube.com/watch?v=dlfail2',
      folder: 'Keep',
    })
    await waitForState(derived.id, 'failed')
    await waitForState(chosen.id, 'failed')
    expect(job(derived.id)?.folder).toBe('Fake Uploader')

    expect(manager.retry(derived.id)).toMatchObject({ folder: null, folderFromUploader: true })
    expect(manager.retry(chosen.id)).toMatchObject({ folder: 'Keep', folderFromUploader: false })
  })

  it('creates a batch in order, all or none, labelled with the playlist', async () => {
    await manager.start(new Promise(() => {}))
    const created = await manager.createMany({
      playlistTitle: ' My list ',
      jobs: [
        { url: 'https://www.youtube.com/watch?v=one' },
        { url: 'https://www.youtube.com/watch?v=two', customName: 'Second' },
      ],
    })
    expect(
      created.map(({ url, customName, playlistTitle, state }) => [
        url,
        customName,
        playlistTitle,
        state,
      ]),
    ).toEqual([
      ['https://www.youtube.com/watch?v=one', null, 'My list', 'queued'],
      ['https://www.youtube.com/watch?v=two', 'Second', 'My list', 'queued'],
    ])
    expect(manager.list().jobs.map(({ id }) => id)).toEqual(created.map(({ id }) => id))

    await expect(
      manager.createMany({
        jobs: [{ url: 'https://www.youtube.com/watch?v=three' }, { url: VIDEO, customName: '..' }],
      }),
    ).rejects.toThrow(
      expect.objectContaining({
        code: 'invalid_name',
        message: expect.stringMatching(/^Video 2: /),
      }),
    )
    const [long] = await manager.createMany({
      playlistTitle: 'x'.repeat(1000),
      jobs: [{ url: VIDEO }],
    })
    expect(long?.playlistTitle).toHaveLength(300)
    expect(manager.list().jobs).toHaveLength(3)
  })

  it('rejects bad input up front', async () => {
    await manager.start(Promise.resolve())
    await expect(manager.create({ url: 'youtube.com/watch?v=x' })).rejects.toThrow(
      expect.objectContaining({ code: 'invalid_url' }),
    )
    await expect(manager.create({ url: VIDEO, customName: ' .. ' })).rejects.toThrow(
      expect.objectContaining({ code: 'invalid_name' }),
    )
  })

  it('remembers only sign-in failures, and forgets one once the video downloads', async () => {
    const failures = signInFailures()
    await manager.start(Promise.resolve())
    const plain = await manager.create({ url: 'https://www.youtube.com/watch?v=probefail' })
    await waitForState(plain.id, 'failed')
    expect(failures.current()).toEqual(new Map())

    failures.record('abc123', 'Age-restricted', failures.fingerprint())
    const { id } = await manager.create({ url: VIDEO })
    await waitForState(id, 'done')
    expect(failures.current()).toEqual(new Map())
  })

  it('remembers a sign-in failure during the download under the probed video id', async () => {
    await manager.start(Promise.resolve())
    const { id } = await manager.create({ url: 'https://www.youtube.com/watch?v=dlauth1' })
    await waitForState(id, 'failed')
    expect(signInFailures().current()).toEqual(new Map([['dlauth1', 'Age-restricted']]))
  })

  it('passes each process its own copy of the cookie jar', async () => {
    const log = join(dirs.root, 'args.log')
    vi.stubEnv('FAKE_YTDLP_ARGS_LOG', log)
    await writeFile(join(dirs.config, 'cookies.txt'), 'cookies')
    await manager.start(Promise.resolve())
    const { id } = await manager.create({ url: VIDEO })
    await waitForState(id, 'done')
    vi.unstubAllEnvs()

    const runs = (await readFile(log, 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    const cookieArgs = runs.map((args: string[]) => args[args.indexOf('--cookies') + 1])
    expect(cookieArgs).toHaveLength(2)
    for (const path of cookieArgs) {
      expect(path).not.toBe(join(dirs.config, 'cookies.txt'))
    }
    expect(await readFile(join(dirs.config, 'cookies.txt'), 'utf8')).toBe('cookies')
  })
})

describe('JobManager queue and cancellation', () => {
  it('holds queued jobs until start-up is ready', async () => {
    let ready!: () => void
    await manager.start(new Promise<void>((resolve) => (ready = resolve)))
    const { id } = await manager.create({ url: VIDEO })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(job(id)?.state).toBe('queued')
    ready()
    await waitForState(id, 'done')
  })

  it('runs at most maxConcurrent jobs and starts the next when a slot frees', async () => {
    manager = createManager(1)
    await manager.start(Promise.resolve())
    const first = await manager.create({ url: SLOW })
    const second = await manager.create({ url: VIDEO })
    await waitForState(first.id, 'downloading')
    expect(job(second.id)?.state).toBe('queued')
    expect(manager.list().slots).toEqual({ used: 1, max: 1 })

    manager.cancel(first.id)
    await waitForState(second.id, 'done')
  })

  it('cancels a running download and removes its temporary files', async () => {
    await manager.start(Promise.resolve())
    const { id } = await manager.create({ url: SLOW })
    await vi.waitFor(async () => expect(await readdir(dirs.incomplete)).toEqual([id]), {
      timeout: 5_000,
    })
    await waitForState(id, 'downloading')

    expect(manager.cancel(id)?.state).toBe('cancelling')
    expect(() => manager.retry(id)).toThrow(expect.objectContaining({ code: 'conflict' }))
    await waitForState(id, 'removed')
    expect(await readdir(dirs.incomplete)).toEqual([])
  })

  it('removes a queued job at once', async () => {
    await manager.start(new Promise(() => {}))
    const { id } = await manager.create({ url: VIDEO })
    expect(manager.cancel(id)).toBeNull()
    expect(job(id)).toBeUndefined()
  })

  it('retries and dismisses failed jobs only', async () => {
    await manager.start(Promise.resolve())
    const failed = await manager.create({ url: 'https://www.youtube.com/watch?v=probefail' })
    await waitForState(failed.id, 'failed')

    expect(manager.retry(failed.id)).toMatchObject({
      state: 'queued',
      error: null,
      finishedAt: null,
    })
    await waitForState(failed.id, 'failed')
    manager.dismiss(failed.id)
    expect(job(failed.id)).toBeUndefined()
    expect(() => manager.dismiss('nope')).toThrow(expect.objectContaining({ code: 'not_found' }))
  })
})

describe('JobManager restarts', () => {
  it('marks interrupted jobs, keeps queued ones, purges finished ones and old temp files', async () => {
    const stored = (id: string, state: JobState) =>
      ({
        id,
        url: VIDEO,
        customName: null,
        playlistTitle: null,
        videoId: null,
        name: null,
        fileName: null,
        sourceUrl: null,
        state,
        progress: null,
        error: null,
        createdAt: '2026-12-09T12:00:00.000Z',
        updatedAt: '2026-12-09T12:00:00.000Z',
        finishedAt: null,
        folder: null,
        folderFromUploader: false,
      }) satisfies Job
    const insert = db.prepare('INSERT INTO jobs (id, seq, data) VALUES (?, ?, ?)')
    insert.run('running', 1, JSON.stringify(stored('running', 'downloading')))
    insert.run('waiting', 2, JSON.stringify(stored('waiting', 'queued')))
    insert.run('finished', 3, JSON.stringify(stored('finished', 'done')))
    insert.run('skipped', 4, JSON.stringify(stored('skipped', 'skipped')))
    const {
      playlistTitle: _,
      folder: _folder,
      folderFromUploader: _fromUploader,
      ...older
    } = stored('older', 'failed')
    insert.run('older', 5, JSON.stringify(older))
    await mkdir(join(dirs.incomplete, 'running'))

    await manager.start(new Promise(() => {}))

    expect(manager.list().jobs.map(({ id, state }) => [id, state])).toEqual([
      ['running', 'interrupted'],
      ['waiting', 'queued'],
      ['older', 'failed'],
    ])
    expect(job('older')).toMatchObject({
      playlistTitle: null,
      folder: null,
      folderFromUploader: false,
    })
    expect(job('running')?.error).toBe('The server restarted during this download.')
    expect(await readdir(dirs.incomplete)).toEqual([])
  })

  it('stops running downloads on shutdown and reports them as interrupted', async () => {
    await manager.start(Promise.resolve())
    const { id } = await manager.create({ url: SLOW })
    await waitForState(id, 'downloading')
    await manager.shutdown()
    expect(job(id)?.state).toBe('interrupted')

    const persisted = db.prepare('SELECT data FROM jobs WHERE id = ?').get(id) as { data: string }
    expect(JSON.parse(persisted.data).state).toBe('interrupted')
  })
})

describe('JobManager edge cases', () => {
  it('cancels during the probe without starting a download', async () => {
    const log = join(dirs.root, 'args.log')
    vi.stubEnv('FAKE_YTDLP_ARGS_LOG', log)
    await manager.start(Promise.resolve())
    const { id } = await manager.create({ url: 'https://www.youtube.com/watch?v=slowprobe' })
    await waitForState(id, 'probing')

    expect(manager.cancel(id)?.state).toBe('cancelling')
    await waitForState(id, 'removed')
    vi.unstubAllEnvs()
    const runs = (await readFile(log, 'utf8').catch(() => '')).trim().split('\n')
    expect(runs.some((line) => line.includes('--no-simulate'))).toBe(false)
    expect(await readdir(dirs.incomplete)).toEqual([])
  })

  it('honours a cancel that is still settling when the server stops', async () => {
    await manager.start(Promise.resolve())
    const { id } = await manager.create({ url: SLOW })
    await waitForState(id, 'downloading')
    manager.cancel(id)
    await manager.shutdown()
    expect(job(id)).toBeUndefined()
    expect(db.prepare('SELECT id FROM jobs WHERE id = ?').get(id)).toBeUndefined()
  })

  it('reports a job stopped during the probe as interrupted', async () => {
    await manager.start(Promise.resolve())
    const { id } = await manager.create({ url: 'https://www.youtube.com/watch?v=slowprobe' })
    await waitForState(id, 'probing')
    await manager.shutdown()
    expect(job(id)?.state).toBe('interrupted')
  })

  it('fails a download whose reported file is outside its job directory', async () => {
    await manager.start(Promise.resolve())
    const { id } = await manager.create({ url: 'https://www.youtube.com/watch?v=escape' })
    await waitForState(id, 'failed')
    expect(job(id)?.error).toBe('yt-dlp reported a file outside the download folder.')
  })

  it('refuses to cancel while the finished file is being moved into place', async () => {
    let release!: (name: string) => void
    manager = new JobManager({
      log: silentLogger,
      db,
      ytdlp: createYtdlp({
        log: silentLogger,
        binary: FAKE_YTDLP,
        cookiesFile: join(dirs.config, 'cookies.txt'),
        tmpDir: join(dirs.config, 'tmp'),
      }),
      library: {
        finalise: () =>
          new Promise(
            (resolve) =>
              (release = (fileName) => resolve({ folder: null, fileName, skipped: false })),
          ),
        existingByVideoId: async () => new Map(),
        folders: async () => [],
      },
      incompleteDir: dirs.incomplete,
      signInFailures: signInFailures(),
      maxConcurrent: 1,
    })
    await manager.start(Promise.resolve())
    const { id } = await manager.create({ url: VIDEO })
    await vi.waitFor(() => expect(release).toBeDefined(), { timeout: 5_000 })

    expect(() => manager.cancel(id)).toThrow(expect.objectContaining({ code: 'conflict' }))
    release('moved.mp4')
    await waitForState(id, 'done')
    expect(job(id)?.fileName).toBe('moved.mp4')
  })

  it('passes yt-dlp the documented arguments, with the URL after --', async () => {
    const log = join(dirs.root, 'args.log')
    vi.stubEnv('FAKE_YTDLP_ARGS_LOG', log)
    await manager.start(Promise.resolve())
    const { id } = await manager.create({ url: VIDEO, customName: '50% off' })
    await waitForState(id, 'done')
    vi.unstubAllEnvs()

    const [probe, download] = (await readFile(log, 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as string[])
    const base = ['--js-runtimes', 'node', '--no-playlist', '--no-colors']
    expect(probe).toEqual([
      ...base,
      '--flat-playlist',
      '--compat-options',
      'no-youtube-unavailable-videos',
      '-J',
      '--',
      VIDEO,
    ])
    expect(download?.slice(0, base.length)).toEqual(base)
    expect(download?.slice(-6)).toEqual([
      '-P',
      join(dirs.incomplete, id),
      '-o',
      'media.%(ext)s',
      '--',
      VIDEO,
    ])
    for (const flag of ['--embed-metadata', '--embed-thumbnail', '--no-simulate']) {
      expect(download).toContain(flag)
    }
    expect(download?.[download.indexOf('-f') + 1]).toBe('bv*+ba/b')
    expect(download?.[download.indexOf('--merge-output-format') + 1]).toBe('mp4')
  })
})

describe('JobManager playlist-linked folders', () => {
  const ID = 'PLfakeLinked01'
  const LINKED = `Fake list [${ID}]`
  const entryUrl = (suffix: string) => `https://www.youtube.com/watch?v=${ID}${suffix}`

  it('lists the videos not in the library without queueing them, then counts queued ones as pending', async () => {
    await mkdir(join(dirs.downloads, LINKED))
    await writeFile(join(dirs.downloads, 'Moved out [PLfakeLinked01b].mp4'), 'x')

    const first = await manager.checkPlaylistFolder(LINKED)
    expect(first).toMatchObject({
      playlistId: ID,
      title: `Playlist ${ID}`,
      inLibrary: 1,
      pending: 0,
      unavailable: 1,
    })
    expect(first.entries.map((entry) => [entry.url, entry.existingFile])).toEqual([
      [entryUrl('a'), null],
    ])
    expect(manager.list().jobs).toEqual([])

    await manager.createMany({ jobs: [{ url: entryUrl('a'), folder: LINKED }] })
    const second = await manager.checkPlaylistFolder(LINKED)
    expect(second).toMatchObject({ entries: [], inLibrary: 1, pending: 1 })
  })

  it('finds nothing new in a playlist that lists only hidden videos', async () => {
    const hidden = 'Hidden list [PLfakeHidden01]'
    await mkdir(join(dirs.downloads, hidden))
    expect(await manager.checkPlaylistFolder(hidden)).toEqual({
      playlistId: 'PLfakeHidden01',
      title: 'Playlist PLfakeHidden01',
      uploader: 'List Owner',
      entries: [],
      inLibrary: 0,
      pending: 0,
      unavailable: 0,
    })
  })

  it('joins a check already running for the folder', async () => {
    await mkdir(join(dirs.downloads, LINKED))
    const [first, second] = await Promise.all([
      manager.checkPlaylistFolder(LINKED),
      manager.checkPlaylistFolder(LINKED),
    ])
    expect(second).toBe(first)
  })

  it('queues into a folder as it is on disk, even if the sanitiser would change its name', async () => {
    await manager.start(new Promise(() => {}))
    const outside = `My  show: live [${ID}]`
    await mkdir(join(dirs.downloads, outside))
    const [kept] = await manager.createMany({ jobs: [{ url: VIDEO, folder: outside }] })
    expect(kept?.folder).toBe(outside)
    const [cleaned] = await manager.createMany({ jobs: [{ url: VIDEO, folder: 'New:  one' }] })
    expect(cleaned?.folder).toBe('New： one')
  })

  it('refuses folders that are missing or not linked', async () => {
    await mkdir(join(dirs.downloads, 'Plain'))
    await expect(manager.checkPlaylistFolder('Nope')).rejects.toMatchObject({
      code: 'not_found',
    })
    await expect(manager.checkPlaylistFolder('Plain')).rejects.toMatchObject({
      code: 'invalid_request',
    })
  })

  it("reports yt-dlp's error when the playlist can't be read", async () => {
    const gone = 'Gone [PLprobefail0001]'
    await mkdir(join(dirs.downloads, gone))
    await expect(manager.checkPlaylistFolder(gone)).rejects.toMatchObject({
      code: 'probe_failed',
      message: 'ERROR: [fake] probefail: Video unavailable',
    })
  })

  it('leaves out a video that needed sign-in until the cookie jar changes', async () => {
    const restricted = 'Restricted [PLsigninList01]'
    const ids = async () =>
      (await manager.checkPlaylistFolder(restricted)).entries.map((entry) => entry.videoId)
    await mkdir(join(dirs.downloads, restricted))
    await manager.start(Promise.resolve())
    expect(await ids()).toEqual(['PLsigninList01a', 'PLsigninList01b'])

    const [failed] = await manager.createMany({
      jobs: [{ url: 'https://www.youtube.com/watch?v=PLsigninList01a', folder: restricted }],
    })
    await waitForState(failed?.id ?? '', 'failed')
    manager.dismiss(failed?.id ?? '')
    const after = await manager.checkPlaylistFolder(restricted)
    expect(after).toMatchObject({ unavailable: 2, pending: 0 })
    expect(after.entries.map((entry) => entry.videoId)).toEqual(['PLsigninList01b'])

    await writeFile(join(dirs.config, 'cookies.txt'), 'cookies')
    expect(await ids()).toEqual(['PLsigninList01a', 'PLsigninList01b'])
  })

  it('lists every new video, beyond one batch', async () => {
    await mkdir(join(dirs.downloads, LINKED))
    const entries = Array.from(
      { length: MAX_BATCH_JOBS + 5 },
      (_, index): EntryInfo => ({
        videoId: `v${index}`,
        url: `https://www.youtube.com/watch?v=v${index}`,
        title: null,
        uploader: null,
        channel: null,
        durationSec: null,
        thumbnailUrl: null,
        unavailable: null,
      }),
    )
    manager = new JobManager({
      log: silentLogger,
      db,
      ytdlp: {
        probe: async (url) => ({
          kind: 'playlist',
          playlistId: ID,
          title: 'Long list',
          uploader: null,
          channel: null,
          webpageUrl: url,
          linkable: true,
          entries,
        }),
        download: () => {
          throw new Error('not downloading')
        },
      },
      library: new Library({
        log: silentLogger,
        downloadsDir: dirs.downloads,
        thumbsDir: dirs.thumbs,
        db,
        media: createFakeMedia(),
      }),
      incompleteDir: dirs.incomplete,
      signInFailures: signInFailures(),
      maxConcurrent: 1,
    })
    const result = await manager.checkPlaylistFolder(LINKED)
    expect(result.entries).toHaveLength(MAX_BATCH_JOBS + 5)
  })
})

describe('JobManager logging', () => {
  /** A logger that keeps its lines, parsed. */
  function captured() {
    const lines: { level: number; msg: string; err?: { stack: string } }[] = []
    const log = pino(
      { level: 'debug', base: null },
      { write: (line) => lines.push(JSON.parse(line)) },
    )
    return { log, lines, failures: () => lines.filter((line) => / failed: /.test(line.msg)) }
  }

  const managerWith = (
    log: pino.Logger,
    library?: ConstructorParameters<typeof JobManager>[0]['library'],
  ) =>
    new JobManager({
      db,
      ytdlp: createYtdlp({
        log: silentLogger,
        binary: FAKE_YTDLP,
        cookiesFile: join(dirs.config, 'cookies.txt'),
        tmpDir: join(dirs.config, 'tmp'),
      }),
      library:
        library ??
        new Library({
          log: silentLogger,
          downloadsDir: dirs.downloads,
          thumbsDir: dirs.thumbs,
          db,
          media: createFakeMedia(),
        }),
      incompleteDir: dirs.incomplete,
      signInFailures: signInFailures(),
      maxConcurrent: 1,
      log,
    })

  it('logs failures outside its control as warnings, without a stack', async () => {
    const { log, failures } = captured()
    manager = managerWith(log)
    await manager.start(Promise.resolve())
    const probe = await manager.create({ url: 'https://www.youtube.com/watch?v=probefail' })
    const download = await manager.create({ url: 'https://www.youtube.com/watch?v=dlfail' })
    await waitForState(probe.id, 'failed')
    await waitForState(download.id, 'failed')

    expect(failures().map(({ level, err }) => [level, err])).toEqual([
      [40, undefined],
      [40, undefined],
    ])
    expect(failures()[1]?.msg).toMatch(/failed: ERROR: \[fake\] dlfail: HTTP Error 403/)
  })

  it('logs its own faults as errors, with the stack', async () => {
    const { log, failures } = captured()
    manager = managerWith(log, {
      finalise: async () => {
        throw new Error('EACCES: permission denied')
      },
      existingByVideoId: async () => new Map(),
      folders: async () => [],
    })
    await manager.start(Promise.resolve())
    const { id } = await manager.create({ url: VIDEO })
    await waitForState(id, 'failed')

    const [failure] = failures()
    expect(failure?.level).toBe(50)
    expect(failure?.msg).toMatch(/Couldn't move the finished file: EACCES/)
    expect(failure?.err?.stack).toContain('Error: EACCES: permission denied')
  })
})
