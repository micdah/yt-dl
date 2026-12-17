// Parses the yt-dlp output lines produced by the templates in client.ts (ADR 0001).
import type { JobProgress } from '../../shared/schemas/index.ts'

export type YtdlpEvent =
  | { type: 'formats'; formats: { formatId: string; size: number | null }[] }
  | {
      type: 'progress'
      formatId: string
      downloaded: number
      total: number | null
      speed: number | null
      eta: number | null
    }
  | { type: 'postprocess'; status: string; postprocessor: string }
  | { type: 'final'; path: string }
  | { type: 'error'; message: string }

const numberOrNull = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

export function parseStdoutLine(line: string): YtdlpEvent | null {
  if (line.startsWith('FINAL ')) return { type: 'final', path: line.slice('FINAL '.length) }

  if (line.startsWith('FORMATS ')) {
    const list = parseJson(line.slice('FORMATS '.length))
    if (!Array.isArray(list)) return { type: 'formats', formats: [] }
    return {
      type: 'formats',
      formats: list.map((entry: Record<string, unknown>) => ({
        formatId: String(entry.format_id),
        size: numberOrNull(entry.filesize) ?? numberOrNull(entry.filesize_approx),
      })),
    }
  }

  const progress = /^P (\S+) (\{.*\})$/.exec(line)
  if (progress) {
    const data = parseJson(progress[2] ?? '') as Record<string, unknown> | null
    if (!data) return null
    return {
      type: 'progress',
      formatId: progress[1] ?? '',
      downloaded: numberOrNull(data.downloaded_bytes) ?? 0,
      total: numberOrNull(data.total_bytes) ?? numberOrNull(data.total_bytes_estimate),
      speed: numberOrNull(data.speed),
      eta: numberOrNull(data.eta),
    }
  }
  return null
}

/** The last `ERROR:` line yt-dlp printed, which is the most specific explanation it gives. */
export function lastErrorLine(stderr: string): string | null {
  return (
    stderr
      .split('\n')
      .filter((line) => line.startsWith('ERROR:'))
      .at(-1) ?? null
  )
}

export interface SignInFailure {
  /** The id from yt-dlp's `[extractor] <id>:` prefix, if the line has one. */
  videoId: string | null
  reason: string
}

// Messages that mean this one video needs an account; reasons read like the playlist badges.
const SIGN_IN_REASONS: readonly [RegExp, string][] = [
  [/confirm your age|inappropriate for some users|age[- ]restricted/i, 'Age-restricted'],
  [/members-only|channel['’]s members|join this channel/i, 'Members only'],
  [/requires payment|premium members/i, 'Premium only'],
  [/only available for registered users|private video\. sign in/i, 'Sign-in required'],
]

/**
 * A yt-dlp error saying the video needs sign-in (ADR 0007). The bot check is YouTube refusing the
 * server, not the video, so it never counts, though it also suggests cookies.
 */
export function signInFailure(message: string): SignInFailure | null {
  if (/not a bot/i.test(message)) return null
  const reason = SIGN_IN_REASONS.find(([pattern]) => pattern.test(message))?.[1]
  if (!reason) return null
  const videoId = /^ERROR: \[[^\]]+\] ([^:\s]+):/.exec(message)?.[1] ?? null
  return { videoId, reason }
}

export function parseStderrLine(line: string): YtdlpEvent | null {
  const postprocess = /^PP (\S+) (\S+)$/.exec(line)
  if (postprocess) {
    return {
      type: 'postprocess',
      status: postprocess[1] ?? '',
      postprocessor: postprocess[2] ?? '',
    }
  }
  if (line.startsWith('ERROR:')) return { type: 'error', message: line }
  return null
}

/** Folds progress events into overall job progress across all requested parts (ADR 0008). */
export class ProgressTracker {
  #parts: { formatId: string; size: number | null; downloaded: number; reported: number | null }[] =
    []
  #current: Extract<YtdlpEvent, { type: 'progress' }> | null = null

  setFormats(formats: { formatId: string; size: number | null }[]): void {
    this.#parts = formats.map((format) => ({ ...format, downloaded: 0, reported: null }))
  }

  update(event: Extract<YtdlpEvent, { type: 'progress' }>): JobProgress {
    this.#current = event
    let part = this.#parts.find((candidate) => candidate.formatId === event.formatId)
    if (!part) {
      part = { formatId: event.formatId, size: null, downloaded: 0, reported: null }
      // Without FORMATS (single-format download) this is the only part.
      if (this.#parts.length === 0) this.#parts.push(part)
    }
    part.downloaded = event.downloaded
    part.reported = event.total
    return this.snapshot()
  }

  snapshot(): JobProgress {
    const sizes = this.#parts.map((part) => part.size ?? part.reported)
    const totalBytes = sizes.every((size) => size !== null)
      ? sizes.reduce<number>((sum, size) => sum + (size ?? 0), 0)
      : null
    const downloadedBytes = this.#parts.reduce((sum, part) => sum + part.downloaded, 0)
    const index = this.#parts.findIndex((part) => part.formatId === this.#current?.formatId)
    return {
      percent: totalBytes ? Math.min(100, (downloadedBytes / totalBytes) * 100) : null,
      downloadedBytes,
      totalBytes: totalBytes || null,
      speedBps: this.#current?.speed ?? null,
      etaSec: this.#current?.eta ?? null,
      part:
        this.#parts.length > 1 && index >= 0
          ? { index: index + 1, count: this.#parts.length }
          : null,
      postprocessor: null,
    }
  }
}
