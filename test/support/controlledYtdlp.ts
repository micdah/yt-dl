// An in-process yt-dlp adapter whose calls the test settles, so it decides the order of events.
// It mirrors the real adapter (src/server/ytdlp/client.ts) running the fake binary
// (test/fakes/yt-dlp.mjs); contract tests in the job manager spec keep the two in step.
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ExitStatus, RunningProcess } from '../../src/server/process.ts'
import type { DownloadRequest, Ytdlp } from '../../src/server/ytdlp/client.ts'
import type { YtdlpEvent } from '../../src/server/ytdlp/output.ts'
import { ProbeError, type ProbeInfo, type VideoInfo } from '../../src/server/ytdlp/probe.ts'
import { Arrivals } from './heldCalls.ts'

/** What the fake binary reports for a video URL. */
export function fakeVideoInfo(url: string): VideoInfo {
  const parsed = new URL(url)
  const id = parsed.searchParams.get('v') ?? parsed.pathname.split('/').pop() ?? 'unknown'
  return {
    kind: 'video',
    videoId: id,
    title: `Title of ${id}`,
    uploader: 'Fake Uploader',
    channel: 'Fake Channel',
    durationSec: 123,
    thumbnailUrl: `https://img.example/${id}.jpg`,
    webpageUrl: `https://www.youtube.com/watch?v=${id}`,
    videoFormat: null,
  }
}

/** A probe in progress. */
export interface ProbeCall {
  readonly url: string
  /** Whether the caller aborted it. */
  readonly aborted: boolean
  /**
   * Keeps an aborted probe pending, as one whose process is still closing, until the test settles
   * it. Otherwise an abort fails the probe at once, as the adapter's does once its process closed.
   */
  ignoreAbort: boolean
  /** Succeeds with `info`, by default what the fake binary reports for the URL. */
  resolve(info?: ProbeInfo): void
  /** Fails with yt-dlp's last error line, as the adapter does for a non-zero exit. */
  fail(message: string): void
}

/** A download process in progress. */
export interface DownloadCall {
  readonly request: DownloadRequest
  /** The signals sent to the process so far, in order. */
  readonly signals: readonly NodeJS.Signals[]
  /** Whether the process has closed. */
  readonly closed: boolean
  /**
   * Makes `stop()` leave the process running, as one that ignores SIGTERM. `kill()` still ends it.
   * Unlike the adapter, nothing escalates to SIGKILL by itself.
   */
  ignoreStop: boolean
  /** Ends the process with `status`. */
  exit(status: ExitStatus): void
  /**
   * Plays the start of a run, as the fake binary does before its `hang` marker holds it: formats,
   * the first part file and a progress line.
   */
  progress(): Promise<void>
  /**
   * Plays the rest of a successful run, as the fake binary does: formats, progress, the merge, the
   * finished file in the job directory, then exit code 0.
   */
  complete(): Promise<void>
  /** Ends the run with a yt-dlp error, as the fake binary does for its `dlfail` marker. */
  fail(message: string): void
}

const FILE_NAME = 'media.mp4'
const PARTS = [
  { formatId: '401', size: 800 },
  { formatId: '251', size: 200 },
]

function progressEvent(formatId: string, downloaded: number, total: number): YtdlpEvent {
  return { type: 'progress', formatId, downloaded, total, speed: 1000, eta: 1 }
}

export class ControlledYtdlp implements Pick<Ytdlp, 'probe' | 'download'> {
  readonly probes = new Arrivals<ProbeCall>()
  readonly downloads = new Arrivals<DownloadCall>()

  readonly probe = (url: string, signal?: AbortSignal): Promise<ProbeInfo> => {
    const { promise, resolve, reject } = Promise.withResolvers<ProbeInfo>()
    let aborted = false
    const call: ProbeCall = {
      url,
      get aborted(): boolean {
        return aborted
      },
      ignoreAbort: false,
      resolve: (info?: ProbeInfo) => resolve(info ?? fakeVideoInfo(url)),
      fail: (message) => reject(new ProbeError('probe_failed', message)),
    }
    // A stopped probe process exits without an ERROR line, so the adapter reports this message.
    const abort = (): void => {
      aborted = true
      if (!call.ignoreAbort) call.fail("yt-dlp couldn't read this URL.")
    }
    if (signal?.aborted) abort()
    else signal?.addEventListener('abort', abort, { once: true })
    void promise.catch(() => {}).finally(() => signal?.removeEventListener('abort', abort))
    this.probes.add(call)
    return promise
  }

  readonly download = (
    request: DownloadRequest,
    onEvent: (event: YtdlpEvent) => void,
  ): RunningProcess => {
    const closed = Promise.withResolvers<ExitStatus>()
    const signals: NodeJS.Signals[] = []
    let ended = false
    const exit = (status: ExitStatus): void => {
      if (ended) return
      ended = true
      closed.resolve(status)
    }
    const emit = (event: YtdlpEvent): void => {
      if (!ended) onEvent(event)
    }
    const writePart = (formatId: string): Promise<void> =>
      writeFile(join(request.jobDir, `${FILE_NAME}.f${formatId}.part`), '')
    const call: DownloadCall = {
      request,
      signals,
      get closed(): boolean {
        return ended
      },
      ignoreStop: false,
      exit,
      async progress() {
        const [first] = PARTS
        if (!first) return
        emit({ type: 'formats', formats: PARTS.map(({ formatId, size }) => ({ formatId, size })) })
        await writePart(first.formatId)
        emit(progressEvent(first.formatId, first.size / 4, first.size))
      },
      async complete() {
        emit({ type: 'formats', formats: PARTS.map(({ formatId, size }) => ({ formatId, size })) })
        for (const { formatId, size } of PARTS) {
          await writePart(formatId)
          emit(progressEvent(formatId, size, size))
        }
        emit({ type: 'postprocess', status: 'started', postprocessor: 'Merger' })
        emit({ type: 'postprocess', status: 'finished', postprocessor: 'Merger' })
        await writeFile(join(request.jobDir, FILE_NAME), 'fake media')
        emit({ type: 'final', path: join(request.jobDir, FILE_NAME) })
        exit({ code: 0, signal: null })
      },
      fail(message) {
        emit({ type: 'error', message })
        exit({ code: 1, signal: null })
      },
    }
    this.downloads.add(call)
    return {
      closed: closed.promise,
      stop(): void {
        if (ended || signals.includes('SIGTERM')) return
        signals.push('SIGTERM')
        if (!call.ignoreStop) exit({ code: null, signal: 'SIGTERM' })
      },
      kill(): void {
        if (ended) return
        signals.push('SIGKILL')
        exit({ code: null, signal: 'SIGKILL' })
      },
    }
  }
}
