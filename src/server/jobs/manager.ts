// Download jobs: lifecycle, concurrency and persistence (ADR 0009).
import { randomUUID } from 'node:crypto'
import { mkdir, rm } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import {
  CANCELLABLE_JOB_STATES,
  type CreateJobRequest,
  type Job,
  type JobState,
} from '../../shared/api.ts'
import { isHttpUrl } from '../../shared/url.ts'
import { AppError } from '../errors.ts'
import type { FinaliseRequest } from '../library/library.ts'
import { inferredBaseName, sanitiseBaseName, sanitiseId, stripMediaExtension } from '../naming.ts'
import type { RunningProcess } from '../process.ts'
import type { ProbeInfo, Ytdlp } from '../ytdlp/client.ts'
import { ProgressTracker } from '../ytdlp/output.ts'

const SLOT_STATES: readonly JobState[] = ['probing', 'downloading', 'processing', 'cancelling']
const INTERRUPTED_MESSAGE = 'The server restarted during this download.'

export interface JobManagerOptions {
  db: DatabaseSync
  ytdlp: Pick<Ytdlp, 'probe' | 'download'>
  library: { finalise(request: FinaliseRequest): Promise<string> }
  incompleteDir: string
  maxConcurrent: number
  doneVisibleMs?: number
  shutdownGraceMs?: number
  log?: (message: string) => void
}

interface DownloadTarget {
  videoId: string
  baseName: string
  jobDir: string
  info: ProbeInfo
}

type Outcome =
  | { kind: 'done'; fileName: string }
  | { kind: 'failed'; message: string }
  | { kind: 'cancelled' }
  | { kind: 'stopped' }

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
}

export class JobManager {
  readonly #options: JobManagerOptions
  readonly #jobs = new Map<string, Tracked>()
  #nextSeq = 1
  #accepting = false
  #stopping = false

  constructor(options: JobManagerOptions) {
    this.#options = options
  }

  /** Recovers persisted jobs, then opens the queue once `ready` settles (ADR 0005, 0009). */
  async start(ready: Promise<unknown>) {
    const rows = this.#options.db.prepare('SELECT seq, data FROM jobs ORDER BY seq').all() as {
      seq: number
      data: string
    }[]
    for (const row of rows) {
      const job = JSON.parse(row.data) as Job
      this.#nextSeq = Math.max(this.#nextSeq, row.seq + 1)
      // A finished or cancelled job has nothing left to show or retry.
      if (job.state === 'done' || job.state === 'cancelling') {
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
    await rm(this.#options.incompleteDir, { recursive: true, force: true })
    await mkdir(this.#options.incompleteDir, { recursive: true })

    void ready.finally(() => {
      this.#accepting = true
      this.#pump()
    })
  }

  list(): { jobs: Job[]; slots: { used: number; max: number } } {
    return {
      jobs: [...this.#jobs.values()].map(({ job }) => structuredClone(job)),
      slots: { used: this.#slotsUsed(), max: this.#options.maxConcurrent },
    }
  }

  create(request: CreateJobRequest): Job {
    if (typeof request.url !== 'string' || !isHttpUrl(request.url.trim())) {
      throw new AppError('invalid_url', 'Enter a full link starting with https://')
    }
    if (request.customName !== undefined) {
      const name =
        typeof request.customName === 'string'
          ? sanitiseBaseName(stripMediaExtension(request.customName))
          : null
      if (!name) throw new AppError('invalid_name', "The file name can't be empty or only dots.")
    }
    const now = new Date().toISOString()
    const job: Job = {
      id: randomUUID(),
      url: request.url.trim(),
      customName: request.customName ?? null,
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
    }
    this.#jobs.set(job.id, this.#track(job))
    this.#persist(job)
    const created = structuredClone(job)
    this.#pump()
    return created
  }

  /** Returns the job while it is cancelling, or null once a queued job was removed. */
  cancel(id: string): Job | null {
    const tracked = this.#require(id)
    const { job } = tracked
    if (job.state === 'queued') {
      this.#remove(id)
      return null
    }
    if (!CANCELLABLE_JOB_STATES.includes(job.state) || tracked.finalising) {
      throw new AppError('conflict', "This download can't be cancelled now.")
    }
    tracked.cancelRequested = true
    this.#setState(tracked, 'cancelling')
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
    })
    tracked.cancelRequested = false
    this.#setState(tracked, 'queued')
    const queued = structuredClone(job)
    this.#pump()
    return queued
  }

  dismiss(id: string) {
    const { job } = this.#require(id)
    if (job.state !== 'failed' && job.state !== 'interrupted') {
      throw new AppError('conflict', 'Only failed or interrupted downloads can be dismissed.')
    }
    this.#remove(id)
  }

  /** Stops running downloads so they don't outlive the server; they come back as interrupted. */
  async shutdown() {
    this.#stopping = true
    this.#accepting = false
    const running = [...this.#jobs.values()].filter((tracked) => tracked.running)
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

  #slotsUsed(): number {
    return [...this.#jobs.values()].filter(({ job }) => SLOT_STATES.includes(job.state)).length
  }

  #pump() {
    if (!this.#accepting || this.#stopping) return
    for (const tracked of this.#jobs.values()) {
      if (this.#slotsUsed() >= this.#options.maxConcurrent) return
      if (tracked.job.state !== 'queued') continue
      this.#setState(tracked, 'probing')
      const run: Promise<void> = this.#run(tracked)
        .catch((error: unknown) =>
          this.#fail(tracked, `Unexpected error: ${(error as Error).message}`),
        )
        .finally(() => {
          // A retry may already have started a newer run for this job.
          if (tracked.running === run) tracked.running = null
          this.#pump()
        })
      tracked.running = run
    }
  }

  async #run(tracked: Tracked) {
    const { job } = tracked
    tracked.probeAbort = new AbortController()
    let info: ProbeInfo
    try {
      info = await this.#options.ytdlp.probe(job.url, tracked.probeAbort.signal)
    } catch (error) {
      if (!this.#stopping && !tracked.cancelRequested) this.#fail(tracked, (error as Error).message)
      return this.#settleCancel(tracked)
    } finally {
      tracked.probeAbort = null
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

    let outcome: Outcome
    try {
      outcome = await this.#download(tracked, target)
    } catch (error) {
      outcome = { kind: 'failed', message: `Unexpected error: ${(error as Error).message}` }
    }
    // Clean up before reporting, so a retry never races this job's leftovers.
    await rm(target.jobDir, { recursive: true, force: true })

    if (outcome.kind === 'stopped') return
    if (outcome.kind === 'cancelled') return this.#settleCancel(tracked)
    if (outcome.kind === 'failed') return this.#fail(tracked, outcome.message)
    job.fileName = outcome.fileName
    job.progress = null
    job.finishedAt = new Date().toISOString()
    this.#setState(tracked, 'done')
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

    const tracker = new ProgressTracker()
    let finalPath: string | null = null
    let lastError: string | null = null
    tracked.process = this.#options.ytdlp.download(
      { url: job.url, jobDir: target.jobDir },
      (event) => {
        if (event.type === 'formats') tracker.setFormats(event.formats)
        else if (event.type === 'progress' && job.state === 'downloading') {
          job.progress = tracker.update(event)
        } else if (event.type === 'postprocess') {
          if (job.state === 'downloading') this.#setState(tracked, 'processing')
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
      }
    }
    if (!finalPath) {
      return { kind: 'failed', message: 'yt-dlp finished without reporting the downloaded file.' }
    }
    if (!resolve(finalPath).startsWith(resolve(target.jobDir) + sep)) {
      return { kind: 'failed', message: 'yt-dlp reported a file outside the download folder.' }
    }

    tracked.finalising = true
    try {
      const fileName = await this.#options.library.finalise({
        sourcePath: finalPath,
        baseName: target.baseName,
        videoId: target.videoId,
        sourceUrl: target.info.webpageUrl,
        durationSec: target.info.durationSec,
      })
      return { kind: 'done', fileName }
    } catch (error) {
      return {
        kind: 'failed',
        message: `Couldn't move the finished file: ${(error as Error).message}`,
      }
    } finally {
      tracked.finalising = false
    }
  }

  /** A cancelled job is removed as soon as its process has closed (ADR 0009). */
  #settleCancel(tracked: Tracked) {
    if (tracked.cancelRequested && !this.#stopping) this.#remove(tracked.job.id)
  }

  #fail(tracked: Tracked, message: string) {
    tracked.job.error = message
    tracked.job.progress = null
    tracked.job.finishedAt = new Date().toISOString()
    this.#setState(tracked, 'failed')
    this.#options.log?.(`job ${tracked.job.id} failed: ${message}`)
  }

  #setState(tracked: Tracked, state: JobState) {
    tracked.job.state = state
    tracked.job.updatedAt = new Date().toISOString()
    if (state !== 'downloading' && state !== 'processing') tracked.job.progress = null
    this.#persist(tracked.job)
  }

  #remove(id: string) {
    clearTimeout(this.#jobs.get(id)?.removal)
    this.#jobs.delete(id)
    this.#deleteRow(id)
  }

  /** Progress is not stored; rows are written on state changes only (ADR 0009). */
  #persist(job: Job) {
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

  #deleteRow(id: string) {
    this.#options.db.prepare('DELETE FROM jobs WHERE id = ?').run(id)
  }
}
