// The yt-dlp CLI behind a small interface (ADR 0001, 0006, 0008).
import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { type RunningProcess, runToCompletion, startProcess } from '../process.ts'
import { lastErrorLine, parseStderrLine, parseStdoutLine, type YtdlpEvent } from './output.ts'

export interface ProbeInfo {
  videoId: string
  title: string | null
  uploader: string | null
  channel: string | null
  durationSec: number | null
  thumbnailUrl: string | null
  webpageUrl: string
}

export class ProbeError extends Error {
  readonly code: 'unsupported' | 'probe_failed'

  constructor(code: 'unsupported' | 'probe_failed', message: string) {
    super(message)
    this.code = code
  }
}

export interface DownloadRequest {
  url: string
  jobDir: string
}

export interface Ytdlp {
  probe(url: string, signal?: AbortSignal): Promise<ProbeInfo>
  download(request: DownloadRequest, onEvent: (event: YtdlpEvent) => void): RunningProcess
}

export interface YtdlpOptions {
  binary: string
  /** Optional cookie jar; every process gets its own copy because yt-dlp writes it back. */
  cookiesFile: string
  tmpDir: string
  killGraceMs?: number
}

const PROBE_TIMEOUT_MS = 60_000

const DOWNLOAD_ARGS = [
  '--newline',
  '--progress',
  '--progress-template',
  'download:P %(info.format_id)s %(progress)j',
  '--progress-template',
  'postprocess:PP %(progress.status)s %(progress.postprocessor)s',
  '-f',
  'bv*+ba/b',
  '--merge-output-format',
  'mp4',
  '--embed-metadata',
  '--embed-thumbnail',
  '--print',
  'before_dl:FORMATS %(requested_formats.:.{format_id,filesize,filesize_approx})j',
  '--print',
  'after_move:FINAL %(filepath)s',
  '--no-simulate',
]

const stringOrNull = (value: unknown) => (typeof value === 'string' && value ? value : null)

export function createYtdlp(options: YtdlpOptions): Ytdlp {
  function baseArgs(cookieCopy: string | null): string[] {
    return [
      '--js-runtimes',
      'node',
      '--no-playlist',
      '--no-colors',
      ...(cookieCopy ? ['--cookies', cookieCopy] : []),
    ]
  }

  function copyCookies(target: string): string | null {
    if (!existsSync(options.cookiesFile)) return null
    copyFileSync(options.cookiesFile, target)
    return target
  }

  return {
    async probe(url, signal) {
      const cookieCopy = copyCookies(join(options.tmpDir, `probe-${randomUUID()}.txt`))
      try {
        const run = await runToCompletion(
          options.binary,
          [...baseArgs(cookieCopy), '--flat-playlist', '-J', '--', url],
          { timeoutMs: PROBE_TIMEOUT_MS, signal },
        )
        if (run.code !== 0) {
          throw new ProbeError(
            'probe_failed',
            run.timedOut
              ? 'Looking up the video took too long.'
              : (lastErrorLine(run.stderr) ?? "yt-dlp couldn't read this URL."),
          )
        }
        const info = JSON.parse(run.stdout) as Record<string, unknown>
        if (info._type === 'playlist' || info._type === 'multi_video') {
          throw new ProbeError(
            'unsupported',
            "Playlists aren't supported — paste a single video link.",
          )
        }
        if (info.live_status === 'is_live' || info.live_status === 'is_upcoming') {
          throw new ProbeError('unsupported', "Live streams aren't supported.")
        }
        if (typeof info.id !== 'string' || !info.id) {
          throw new ProbeError('probe_failed', "yt-dlp didn't report an id for this video.")
        }
        return {
          videoId: info.id,
          title: stringOrNull(info.title),
          uploader: stringOrNull(info.uploader),
          channel: stringOrNull(info.channel),
          durationSec: typeof info.duration === 'number' ? info.duration : null,
          thumbnailUrl: stringOrNull(info.thumbnail),
          webpageUrl: stringOrNull(info.webpage_url) ?? url,
        }
      } catch (error) {
        if (error instanceof SyntaxError) {
          throw new ProbeError('probe_failed', "yt-dlp's answer couldn't be read.")
        }
        throw error
      } finally {
        if (cookieCopy) await rm(cookieCopy, { force: true })
      }
    },

    download({ url, jobDir }, onEvent) {
      // Kept in /config, not the job dir: the share is readable by every SMB client.
      const cookieCopy = copyCookies(join(options.tmpDir, `download-${randomUUID()}.txt`))
      const emit = (event: YtdlpEvent | null) => event && onEvent(event)
      const running = startProcess(
        options.binary,
        [
          ...baseArgs(cookieCopy),
          ...DOWNLOAD_ARGS,
          '-P',
          jobDir,
          // A fixed name: the real one is applied at finalise, and literal template text would be
          // subject to yt-dlp's %(field)s and $VAR expansion.
          '-o',
          'media.%(ext)s',
          '--',
          url,
        ],
        {
          onStdoutLine: (line) => emit(parseStdoutLine(line)),
          onStderrLine: (line) => emit(parseStderrLine(line)),
          killGraceMs: options.killGraceMs,
        },
      )
      if (!cookieCopy) return running
      return {
        ...running,
        closed: running.closed.finally(() => rm(cookieCopy, { force: true })),
      }
    },
  }
}
