// Download jobs: lifecycle, concurrency and persistence (ADR 0008).
import { randomUUID } from 'node:crypto'
import { mkdir, rm } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { CANCELLABLE_JOB_STATES } from '../../shared/constants.ts'
import { splitPlaylistSuffix, youtubePlaylistUrl } from '../../shared/names.ts'
import type {
  CheckFolderResponse,
  CreateJobRequest,
  CreateJobsRequest,
  FileRef,
  Job,
  JobState,
  LibraryFolder,
  PlaylistEntry,
} from '../../shared/schemas/index.ts'
import { isHttpUrl } from '../../shared/url.ts'
import { AppError } from '../errors.ts'
import type { FinaliseRequest, FinaliseResult } from '../library/library.ts'
import type { Logger } from '../logging/logger.ts'
import {
  defaultFolder,
  inferredBaseName,
  sanitiseBaseName,
  sanitiseFolderName,
  sanitiseId,
  stripMediaExtension,
} from '../naming.ts'
import { playlistEntry } from '../preview.ts'
import type { RunningProcess } from '../process.ts'
import { Pump } from '../pump.ts'
import type { Ytdlp } from '../ytdlp/client.ts'
import { ProgressTracker, signInFailure } from '../ytdlp/output.ts'
import { EmptyPlaylistError, ProbeError, type ProbeInfo, type VideoInfo } from '../ytdlp/probe.ts'
import type { SignInFailures } from './signInFailures.ts'

const SLOT_STATES: readonly JobState[] = ['probing', 'downloading', 'processing', 'cancelling']
const UNFINISHED_STATES: readonly JobState[] = ['queued', ...SLOT_STATES]
const INTERRUPTED_MESSAGE = 'The server restarted during this download.'
const MAX_PLAYLIST_TITLE_LENGTH = 300
const PROGRESS_LOG_INTERVAL_MS = 2_000

export interface JobManagerOptions {
  db: DatabaseSync
  ytdlp: Pick<Ytdlp, 'probe' | 'download'>
  library: {
    finalise(request: FinaliseRequest): Promise<FinaliseResult>
    existingByVideoId(): Promise<Map<string, FileRef>>
    folders(): Promise<LibraryFolder[]>
  }
  signInFailures: Pick<SignInFailures, 'fingerprint' | 'record' | 'forget' | 'current'>
  incompleteDir: string
  maxConcurrent: number
  doneVisibleMs?: number
  shutdownGraceMs?: number
  /** The `jobs` logger (ADR 0016). */
  log: Logger
}

interface DownloadTarget {
  videoId: string
  baseName: string
  jobDir: string
  info: VideoInfo
}

type Outcome =
  | { kind: 'done'; folder: string | null; fileName: string; skipped: boolean }
  | { kind: 'failed'; message: string; failure?: Failure }
  | { kind: 'cancelled' }
  | { kind: 'stopped' }

/**
 * The request's folder: omitted (the uploader's), null (the root) or a sanitised name. A name that
 * is a folder on disk is kept as it is, since sanitising one made outside the app could change it
 * and split it in two (ADR 0009).
 */
async function validFolder(
  request: CreateJobRequest,
  onDisk: () => Promise<readonly string[]>,
): Promise<string | null | undefined> {
  const { folder } = request
  if (folder === undefined || folder === null) return folder
  const name = sanitiseFolderName(folder)
  if (name !== folder && (await onDisk()).includes(folder)) return folder
  if (!name) throw new AppError('invalid_name', "The folder name can't be empty or only dots.")
  return name
}

/** Why a job failed, for its log entry: outside causes are warnings, our own faults errors (ADR 0016). */
interface Failure {
  err?: unknown
  internal: boolean
}

/** Short enough to read in a log line; the full id is in the entry's `job` field. */
const shortId = (job: Job): string => job.id.slice(0, 8)

/** Where a job saves, as the log describes it. */
function destination(job: Job): string {
  if (job.folderFromUploader && job.folder === null) return "the uploader's folder"
  return job.folder === null ? 'no folder' : `"${job.folder}"`
}

function settlesWithin(promise: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), ms)
  })
  return Promise.race([promise.then(() => true), timeout]).finally(() => clearTimeout(timer))
}

interface Tracked {
  job: Job
  probeAbort: AbortController | null
  process: RunningProcess | null
  cancelRequested: boolean
  finalising: boolean
  running: Promise<void> | null
  removal?: NodeJS.Timeout
  progressLoggedAt?: number
  /** The cookie jar's fingerprint when the job's latest yt-dlp process started. */
  cookies?: string
}

export class JobManager {
  readonly #options: JobManagerOptions
  readonly #jobs = new Map<string, Tracked>()
  readonly #checks = new Map<string, Promise<CheckFolderResponse>>()
  #nextSeq = 1
  #stopping = false

  readonly #log: Logger
  readonly #downloads: Pump<Tracked>

  constructor(options: JobManagerOptions) {
    this.#options = options
    this.#log = options.log
    this.#downloads = new Pump({
      limit: options.maxConcurrent,
      next: (): Tracked | undefined => this.#oldestQueued(),
      run: (tracked: Tracked): Promise<void> => this.#start(tracked),
    })
  }

  /** Recovers persisted jobs, then opens the queue once `ready` settles (ADR 0005, 0008). */
  async start(ready: Promise<unknown>): Promise<void> {
    const rows = this.#options.db.prepare('SELECT seq, data FROM jobs ORDER BY seq').all() as {
      seq: number
      data: string
    }[]
    for (const row of rows) {
      const job = JSON.parse(row.data) as Job
      job.playlistTitle ??= null
      // Jobs stored before folders existed keep saving to the download root.
      job.folder ??= null
      job.folderFromUploader ??= false
      this.#nextSeq = Math.max(this.#nextSeq, row.seq + 1)
      // A finished or cancelled job has nothing left to show or retry.
      if (job.state === 'done' || job.state === 'skipped' || job.state === 'cancelling') {
        this.#deleteRow(job.id)
        continue
      }
      if (SLOT_STATES.includes(job.state)) {
        Object.assign(job, { state: 'interrupted', error: INTERRUPTED_MESSAGE, progress: null })
        job.updatedAt = new Date().toISOString()
      }
      this.#jobs.set(job.id, this.#track(job))
      this.#persist(job)
    }
    if (this.#jobs.size > 0) {
      const interrupted = [...this.#jobs.values()].filter(
        ({ job }) => job.state === 'interrupted',
      ).length
      this.#log.info(
        { jobs: this.#jobs.size, interrupted },
        `Recovered ${this.#jobs.size} jobs from the database, ${interrupted} interrupted`,
      )
    }
    await rm(this.#options.incompleteDir, { recursive: true, force: true })
    await mkdir(this.#options.incompleteDir, { recursive: true })

    void ready.finally(() => {
      if (!this.#stopping) this.#downloads.resume()
    })
  }

  list(): { jobs: Job[]; slots: { used: number; max: number } } {
    return {
      jobs: [...this.#jobs.values()].map(({ job }) => structuredClone(job)),
      slots: { used: this.#downloads.active, max: this.#downloads.limit },
    }
  }

  async create(request: CreateJobRequest): Promise<Job> {
    return this.#add([await this.#validate(request, this.#folderNames())], null)[0] as Job
  }

  /** Creates one job per item, all or none, in order (a playlist's picked videos). */
  async createMany(request: CreateJobsRequest): Promise<Job[]> {
    const { jobs, playlistTitle } = request
    const onDisk = this.#folderNames()
    const valid: CreateJobRequest[] = []
    for (const [index, item] of jobs.entries()) {
      try {
        valid.push(await this.#validate(item, onDisk))
      } catch (error) {
        if (!(error instanceof AppError)) throw error
        throw new AppError(error.code, `Video ${index + 1}: ${error.message}`)
      }
    }
    return this.#add(valid, playlistTitle?.trim().slice(0, MAX_PLAYLIST_TITLE_LENGTH) || null)
  }

  /** The folder names on disk, read at most once per request and only when one is needed. */
  #folderNames(): () => Promise<readonly string[]> {
    let names: Promise<readonly string[]> | undefined
    return (): Promise<readonly string[]> => {
      names ??= this.#options.library
        .folders()
        .then((folders): string[] => folders.map((folder) => folder.name))
      return names
    }
  }

  /**
   * The videos of a playlist-linked folder's playlist that are available (ADR 0007), aren't in the
   * library and have no unfinished job (ADR 0013). Queues nothing. A check already running is joined.
   */
  checkPlaylistFolder(folder: string): Promise<CheckFolderResponse> {
    const running = this.#checks.get(folder)
    if (running) return running
    const check = this.#checkPlaylistFolder(folder).finally(() => this.#checks.delete(folder))
    this.#checks.set(folder, check)
    return check
  }

  async #checkPlaylistFolder(folder: string): Promise<CheckFolderResponse> {
    const { library, ytdlp } = this.#options
    if (!(await library.folders()).some((item) => item.name === folder)) {
      throw new AppError('not_found', 'Folder not found.')
    }
    const { label, playlistId } = splitPlaylistSuffix(folder)
    if (!playlistId) {
      throw new AppError('invalid_request', `"${label}" isn't linked to a playlist.`)
    }
    let info: ProbeInfo
    try {
      info = await ytdlp.probe(youtubePlaylistUrl(playlistId))
    } catch (error) {
      if (error instanceof EmptyPlaylistError) info = error.playlist
      else if (error instanceof ProbeError) throw new AppError('probe_failed', error.message)
      else throw error
    }
    if (info.kind !== 'playlist') {
      throw new AppError('probe_failed', "The linked playlist doesn't list videos anymore.")
    }
    const existing = await library.existingByVideoId()
    const signInFailures = this.#options.signInFailures.current()
    const unfinished = [...this.#jobs.values()]
      .map(({ job }) => job)
      .filter((job) => UNFINISHED_STATES.includes(job.state))
    const pendingUrls = new Set(unfinished.map((job) => job.url))
    const pendingIds = new Set(unfinished.map((job) => job.videoId))
    const entries: PlaylistEntry[] = []
    let inLibrary = 0
    let unavailable = 0
    let pending = 0
    for (const entry of info.entries.map((item) => playlistEntry(item, existing, signInFailures))) {
      if (entry.existingFile) inLibrary += 1
      else if (entry.unavailable) unavailable += 1
      else if (pendingUrls.has(entry.url) || pendingIds.has(sanitiseId(entry.videoId))) pending += 1
      else entries.push(entry)
    }
    const result = {
      playlistId: info.playlistId,
      title: info.title,
      uploader: info.uploader ?? info.channel,
      entries,
      inLibrary,
      pending,
      unavailable,
    }
    this.#log.info(
      { folder, new: entries.length, inLibrary, pending, unavailable },
      `Checked "${label}" for new videos: ${entries.length} new`,
    )
    return result
  }

  async #validate(
    request: CreateJobRequest,
    onDisk: () => Promise<readonly string[]>,
  ): Promise<CreateJobRequest> {
    if (!isHttpUrl(request.url.trim())) {
      throw new AppError('invalid_url', 'Enter a full link starting with https://')
    }
    if (request.customName !== undefined) {
      const name = sanitiseBaseName(stripMediaExtension(request.customName))
      if (!name) throw new AppError('invalid_name', "The file name can't be empty or only dots.")
    }
    return {
      url: request.url.trim(),
      customName: request.customName,
      folder: await validFolder(request, onDisk),
    }
  }

  #add(requests: CreateJobRequest[], playlistTitle: string | null): Job[] {
    const now = new Date().toISOString()
    const jobs = requests.map(
      (request): Job => ({
        id: randomUUID(),
        url: request.url,
        customName: request.customName ?? null,
        playlistTitle,
        folder: request.folder ?? null,
        folderFromUploader: request.folder === undefined,
        videoId: null,
        name: null,
        fileName: null,
        sourceUrl: null,
        state: 'queued',
        progress: null,
        error: null,
        createdAt: now,
        updatedAt: now,
        finishedAt: null,
      }),
    )
    // One transaction: all rows or none, and one commit instead of one per job.
    const { db } = this.#options
    db.exec('BEGIN')
    try {
      for (const job of jobs) this.#persist(job)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    for (const job of jobs) this.#jobs.set(job.id, this.#track(job))
    this.#logQueued(jobs, playlistTitle)
    const created = jobs.map((job) => structuredClone(job))
    this.#downloads.pump()
    return created
  }

  #logQueued(jobs: Job[], playlistTitle: string | null): void {
    const [first] = jobs
    if (jobs.length === 1 && first) {
      this.#log.info(
        {
          job: first.id,
          url: first.url,
          folder: first.folder,
          playlist: playlistTitle ?? undefined,
        },
        `Queued job ${shortId(first)} into ${destination(first)}: ${first.url}`,
      )
      return
    }
    this.#log.info(
      { jobs: jobs.length, playlist: playlistTitle ?? undefined, folder: first?.folder },
      `Queued ${jobs.length} jobs${playlistTitle ? ` from playlist "${playlistTitle}"` : ''}`,
    )
    for (const job of jobs) {
      this.#log.debug({ job: job.id, url: job.url }, `Queued job ${shortId(job)}: ${job.url}`)
    }
  }

  /** Returns the job while it is cancelling, or null once a queued job was removed. */
  cancel(id: string): Job | null {
    const tracked = this.#require(id)
    const { job } = tracked
    if (job.state === 'queued') {
      this.#remove(id)
      this.#log.info({ job: id }, `Removed queued job ${shortId(job)}`)
      return null
    }
    if (!CANCELLABLE_JOB_STATES.includes(job.state) || tracked.finalising) {
      throw new AppError('conflict', "This download can't be cancelled now.")
    }
    tracked.cancelRequested = true
    this.#setState(tracked, 'cancelling')
    this.#log.info({ job: id }, `Cancelling job ${shortId(job)}`)
    tracked.probeAbort?.abort()
    tracked.process?.stop()
    return structuredClone(job)
  }

  retry(id: string): Job {
    const tracked = this.#require(id)
    const { job } = tracked
    if (job.state !== 'failed' && job.state !== 'interrupted') {
      throw new AppError('conflict', 'Only failed or interrupted downloads can be retried.')
    }
    Object.assign(job, {
      videoId: null,
      name: null,
      fileName: null,
      sourceUrl: null,
      progress: null,
      error: null,
      finishedAt: null,
      // The probe picks the uploader's folder again; a chosen folder is kept.
      folder: job.folderFromUploader ? null : job.folder,
    })
    tracked.cancelRequested = false
    this.#setState(tracked, 'queued')
    this.#log.info({ job: id, url: job.url }, `Retrying job ${shortId(job)}`)
    const queued = structuredClone(job)
    this.#downloads.pump()
    return queued
  }

  dismiss(id: string): void {
    const { job } = this.#require(id)
    if (job.state !== 'failed' && job.state !== 'interrupted') {
      throw new AppError('conflict', 'Only failed or interrupted downloads can be dismissed.')
    }
    this.#remove(id)
    this.#log.info({ job: id }, `Dismissed job ${shortId(job)}`)
  }

  /** Stops running downloads so they don't outlive the server; they come back as interrupted. */
  async shutdown(): Promise<void> {
    this.#stopping = true
    this.#downloads.pause()
    const running = [...this.#jobs.values()].filter((tracked) => tracked.running)
    if (running.length > 0) this.#log.info(`Stopping ${running.length} running jobs`)
    for (const tracked of running) {
      clearTimeout(tracked.removal)
      tracked.probeAbort?.abort()
      tracked.process?.stop()
    }
    const settled = Promise.all(running.map((tracked) => tracked.running))
    if (!(await settlesWithin(settled, this.#options.shutdownGraceMs ?? 5_000))) {
      for (const tracked of running) tracked.process?.kill()
      await settlesWithin(settled, 1_000)
    }
    for (const tracked of running) {
      if (tracked.cancelRequested) this.#remove(tracked.job.id)
      else if (SLOT_STATES.includes(tracked.job.state)) {
        Object.assign(tracked.job, { error: INTERRUPTED_MESSAGE, progress: null })
        this.#setState(tracked, 'interrupted')
      }
    }
  }

  #track(job: Job): Tracked {
    return {
      job,
      probeAbort: null,
      process: null,
      cancelRequested: false,
      finalising: false,
      running: null,
    }
  }

  #require(id: string): Tracked {
    const tracked = this.#jobs.get(id)
    if (!tracked) throw new AppError('not_found', 'Download not found.')
    return tracked
  }

  /** Jobs start in creation order; a retried job keeps its place. */
  #oldestQueued(): Tracked | undefined {
    for (const tracked of this.#jobs.values()) {
      if (tracked.job.state === 'queued') return tracked
    }
    return undefined
  }

  #start(tracked: Tracked): Promise<void> {
    // Leaving `queued` before any await keeps the pump from starting this job twice.
    this.#setState(tracked, 'probing')
    this.#log.info(
      { job: tracked.job.id, url: tracked.job.url },
      `Started job ${shortId(tracked.job)} (${this.#downloads.active} of ${this.#downloads.limit} slots in use)`,
    )
    const run: Promise<void> = this.#run(tracked)
      .catch((error: unknown) =>
        this.#fail(tracked, `Unexpected error: ${(error as Error).message}`, {
          err: error,
          internal: true,
        }),
      )
      .finally(() => {
        // A retry may already have started a newer run for this job.
        if (tracked.running === run) tracked.running = null
      })
    tracked.running = run
    return run
  }

  async #run(tracked: Tracked): Promise<void> {
    const { job } = tracked
    tracked.probeAbort = new AbortController()
    tracked.cookies = this.#options.signInFailures.fingerprint()
    let info: ProbeInfo
    try {
      info = await this.#options.ytdlp.probe(job.url, tracked.probeAbort.signal)
    } catch (error) {
      if (!this.#stopping && !tracked.cancelRequested) {
        this.#fail(tracked, (error as Error).message, {
          err: error instanceof ProbeError ? undefined : error,
          internal: !(error instanceof ProbeError),
        })
      }
      return this.#settleCancel(tracked)
    } finally {
      tracked.probeAbort = null
    }

    if (tracked.cancelRequested || this.#stopping) return this.#settleCancel(tracked)
    if (info.kind === 'playlist') {
      return this.#fail(tracked, 'This is a playlist. Pick its videos in the form.', {
        internal: false,
      })
    }
    const target: DownloadTarget = {
      videoId: sanitiseId(info.videoId),
      baseName:
        (job.customName && sanitiseBaseName(stripMediaExtension(job.customName))) ||
        inferredBaseName({ ...info, id: info.videoId }),
      jobDir: join(this.#options.incompleteDir, job.id),
      info,
    }
    Object.assign(job, {
      videoId: info.videoId,
      name: `${target.baseName} [${target.videoId}]`,
      sourceUrl: info.webpageUrl,
    })
    if (job.folderFromUploader) job.folder = defaultFolder(info)
    this.#log.debug(
      { job: job.id, videoId: info.videoId, folder: job.folder },
      `Probed job ${shortId(job)}: "${job.name}"`,
    )

    // One copy per video (ADR 0009): finalise checks again, in case another job got there first.
    const existing = (await this.#options.library.existingByVideoId()).get(target.videoId)
    if (existing) {
      if (tracked.cancelRequested || this.#stopping) return this.#settleCancel(tracked)
      return this.#finish(tracked, existing, true)
    }

    let outcome: Outcome
    try {
      outcome = await this.#download(tracked, target)
    } catch (error) {
      outcome = {
        kind: 'failed',
        message: `Unexpected error: ${(error as Error).message}`,
        failure: { err: error, internal: true },
      }
    }
    // Clean up before reporting, so a retry never races this job's leftovers.
    await rm(target.jobDir, { recursive: true, force: true })

    if (outcome.kind === 'stopped') return
    if (outcome.kind === 'cancelled') return this.#settleCancel(tracked)
    if (outcome.kind === 'failed') return this.#fail(tracked, outcome.message, outcome.failure)
    this.#finish(tracked, { folder: outcome.folder, name: outcome.fileName }, outcome.skipped)
  }

  /** `done`, or `skipped` when the video was already in the library; both clear after a while. */
  #finish(tracked: Tracked, file: FileRef, skipped: boolean): void {
    const { job } = tracked
    job.folder = file.folder
    job.fileName = file.name
    job.progress = null
    job.finishedAt = new Date().toISOString()
    this.#setState(tracked, skipped ? 'skipped' : 'done')
    if (job.videoId) this.#options.signInFailures.forget(job.videoId)
    const saved = file.folder === null ? file.name : `${file.folder}/${file.name}`
    this.#log.info(
      { job: job.id, folder: file.folder, file: file.name },
      skipped
        ? `Skipped job ${shortId(job)}: already in the library as "${saved}"`
        : `Finished job ${shortId(job)}: saved "${saved}"`,
    )
    tracked.removal = setTimeout(() => this.#remove(job.id), this.#options.doneVisibleMs ?? 10_000)
  }

  async #download(tracked: Tracked, target: DownloadTarget): Promise<Outcome> {
    const { job } = tracked
    const interruption = (): Outcome | null =>
      this.#stopping ? { kind: 'stopped' } : tracked.cancelRequested ? { kind: 'cancelled' } : null

    await mkdir(target.jobDir, { recursive: true })
    const beforeStart = interruption()
    if (beforeStart) return beforeStart
    this.#setState(tracked, 'downloading')
    this.#log.info({ job: job.id }, `Downloading job ${shortId(job)}: "${job.name}"`)

    const tracker = new ProgressTracker()
    let finalPath: string | null = null
    let lastError: string | null = null
    tracked.cookies = this.#options.signInFailures.fingerprint()
    tracked.process = this.#options.ytdlp.download(
      { url: job.url, jobDir: target.jobDir, videoFormat: target.info.videoFormat },
      (event) => {
        if (event.type === 'formats') tracker.setFormats(event.formats)
        else if (event.type === 'progress' && job.state === 'downloading') {
          job.progress = tracker.update(event)
          this.#logProgress(tracked)
        } else if (event.type === 'postprocess') {
          if (job.state === 'downloading') {
            this.#setState(tracked, 'processing')
            this.#log.info(
              { job: job.id, postprocessor: event.postprocessor },
              `Downloaded job ${shortId(job)}, post-processing (${event.postprocessor})`,
            )
          }
          job.progress = { ...tracker.snapshot(), postprocessor: event.postprocessor }
        } else if (event.type === 'final') finalPath = event.path
        else if (event.type === 'error') lastError = event.message
      },
    )
    const exit = await tracked.process.closed
    tracked.process = null
    const afterExit = interruption()
    if (afterExit) return afterExit

    if (exit.code !== 0) {
      return {
        kind: 'failed',
        message: lastError ?? exit.error ?? `yt-dlp stopped unexpectedly (exit code ${exit.code}).`,
        failure: { internal: false },
      }
    }
    if (!finalPath) {
      return {
        kind: 'failed',
        message: 'yt-dlp finished without reporting the downloaded file.',
        failure: { internal: false },
      }
    }
    if (!resolve(finalPath).startsWith(resolve(target.jobDir) + sep)) {
      return {
        kind: 'failed',
        message: 'yt-dlp reported a file outside the download folder.',
        failure: { internal: false },
      }
    }

    tracked.finalising = true
    try {
      const { folder, fileName, skipped } = await this.#options.library.finalise({
        sourcePath: finalPath,
        baseName: target.baseName,
        videoId: target.videoId,
        folder: job.folder,
        sourceUrl: target.info.webpageUrl,
        durationSec: target.info.durationSec,
      })
      return { kind: 'done', folder, fileName, skipped }
    } catch (error) {
      return {
        kind: 'failed',
        message: `Couldn't move the finished file: ${(error as Error).message}`,
        failure: { err: error, internal: true },
      }
    } finally {
      tracked.finalising = false
    }
  }

  /** A cancelled job is removed as soon as its process has closed (ADR 0008). */
  #settleCancel(tracked: Tracked): void {
    if (tracked.cancelRequested && !this.#stopping) this.#remove(tracked.job.id)
  }

  #fail(tracked: Tracked, message: string, failure: Failure = { internal: false }): void {
    const { job } = tracked
    job.error = message
    job.progress = null
    job.finishedAt = new Date().toISOString()
    this.#setState(tracked, 'failed')
    this.#log[failure.internal ? 'error' : 'warn'](
      { job: job.id, url: job.url, err: failure.err },
      `Job ${shortId(job)} failed: ${message}`,
    )
    if (!failure.internal) this.#rememberSignIn(tracked, message)
  }

  /** Leaves a video that needs sign-in out of later listings, until the cookie jar changes (ADR 0007). */
  #rememberSignIn({ job, cookies }: Tracked, message: string): void {
    const failure = signInFailure(message)
    // A failed probe leaves videoId unset, so yt-dlp's error line is what names the video.
    const videoId = failure?.videoId ?? job.videoId
    if (!failure || !videoId || !cookies) return
    if (!this.#options.signInFailures.record(videoId, failure.reason, cookies)) return
    this.#log.info(
      { job: job.id, videoId, reason: failure.reason },
      `Remembered ${videoId} as needing sign-in (${failure.reason})`,
    )
  }

  /** Progress at debug level, at most every couple of seconds per job. */
  #logProgress(tracked: Tracked): void {
    const { job } = tracked
    const now = Date.now()
    if (!job.progress || now - (tracked.progressLoggedAt ?? 0) < PROGRESS_LOG_INTERVAL_MS) return
    tracked.progressLoggedAt = now
    const { percent, speedBps, etaSec } = job.progress
    this.#log.debug(
      { job: job.id, percent, speedBps, etaSec },
      `Job ${shortId(job)}: ${percent === null ? '?' : percent.toFixed(1)}%`,
    )
  }

  #setState(tracked: Tracked, state: JobState): void {
    tracked.job.state = state
    tracked.job.updatedAt = new Date().toISOString()
    if (state !== 'downloading' && state !== 'processing') tracked.job.progress = null
    this.#persist(tracked.job)
  }

  #remove(id: string): void {
    clearTimeout(this.#jobs.get(id)?.removal)
    this.#jobs.delete(id)
    this.#deleteRow(id)
  }

  /** Progress is not stored; rows are written on state changes only (ADR 0008). */
  #persist(job: Job): void {
    const data = JSON.stringify({ ...job, progress: null })
    const { db } = this.#options
    const updated = db.prepare('UPDATE jobs SET data = ? WHERE id = ?').run(data, job.id)
    if (updated.changes === 0) {
      db.prepare('INSERT INTO jobs (id, seq, data) VALUES (?, ?, ?)').run(
        job.id,
        this.#nextSeq++,
        data,
      )
    }
  }

  #deleteRow(id: string): void {
    this.#options.db.prepare('DELETE FROM jobs WHERE id = ?').run(id)
  }
}
