// The yt-dlp CLI behind a small interface (ADR 0001, 0007).
import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { Logger } from '../logging/logger.ts'
import { type RunningProcess, runToCompletion, startProcess } from '../process.ts'
import { lastErrorLine, parseStderrLine, parseStdoutLine, type YtdlpEvent } from './output.ts'
import { ProbeError, type ProbeInfo, parseProbe } from './probe.ts'

export { ProbeError, type ProbeInfo } from './probe.ts'

export interface DownloadRequest {
  url: string
  jobDir: string
  /** From the probe; null for yt-dlp's own choice (ADR 0017). */
  videoFormat: string | null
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
  /** The `ytdlp` logger (ADR 0016). */
  log: Logger
}

const PROBE_TIMEOUT_MS = 60_000

const BEST_FORMAT = 'bv*+ba/b'

/** Falls back to yt-dlp's choice when the format is gone since the probe. */
function formatExpression(videoFormat: string | null): string {
  return videoFormat ? `${videoFormat}+ba/${videoFormat}/${BEST_FORMAT}` : BEST_FORMAT
}

const DOWNLOAD_ARGS = [
  '--newline',
  // `--print` implies `--quiet`, which would hide the progress lines.
  '--progress',
  '--progress-template',
  'download:P %(info.format_id)s %(progress)j',
  '--progress-template',
  'postprocess:PP %(progress.status)s %(progress.postprocessor)s',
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

export function createYtdlp(options: YtdlpOptions): Ytdlp {
  const { log } = options

  function baseArgs(cookieCopy: string | null): string[] {
    // YouTube extraction needs a JS runtime; only deno is on by default, so use the image's Node.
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
    async probe(url: string, signal?: AbortSignal): Promise<ProbeInfo> {
      const cookieCopy = copyCookies(join(options.tmpDir, `probe-${randomUUID()}.txt`))
      // Without the compat option yt-dlp re-fetches YouTube playlists with their hidden videos.
      const args = [
        ...baseArgs(cookieCopy),
        '--flat-playlist',
        '--compat-options',
        'no-youtube-unavailable-videos',
        '-J',
        '--',
        url,
      ]
      log.debug({ args }, `Running yt-dlp to probe ${url}`)
      const startedAt = Date.now()
      try {
        const run = await runToCompletion(options.binary, args, {
          timeoutMs: PROBE_TIMEOUT_MS,
          signal,
        })
        if (run.code !== 0) {
          const message = run.timedOut
            ? 'Looking up the video took too long.'
            : (lastErrorLine(run.stderr) ?? "yt-dlp couldn't read this URL.")
          if (!signal?.aborted) {
            log.warn(
              {
                url,
                code: run.code,
                timedOut: run.timedOut,
                stderr: run.stderr.trim() || undefined,
              },
              `yt-dlp couldn't probe ${url}: ${message}`,
            )
          }
          throw new ProbeError('probe_failed', message)
        }
        log.debug({ url }, `Probed ${url} in ${((Date.now() - startedAt) / 1000).toFixed(2)} s`)
        return parseProbe(run.stdout, url)
      } finally {
        if (cookieCopy) await rm(cookieCopy, { force: true })
      }
    },

    download(
      { url, jobDir, videoFormat }: DownloadRequest,
      onEvent: (event: YtdlpEvent) => void,
    ): RunningProcess {
      // Kept in /config, not the job dir: the share is readable by every SMB client.
      const cookieCopy = copyCookies(join(options.tmpDir, `download-${randomUUID()}.txt`))
      const emit = (event: YtdlpEvent | null) => event && onEvent(event)
      const args: string[] = [
        ...baseArgs(cookieCopy),
        ...DOWNLOAD_ARGS,
        '-f',
        formatExpression(videoFormat),
        '-P',
        jobDir,
        // A fixed name: the real one is applied at finalise, and literal template text would be
        // subject to yt-dlp's %(field)s and $VAR expansion.
        '-o',
        'media.%(ext)s',
        '--',
        url,
      ]
      log.debug({ args }, `Running yt-dlp to download ${url}`)
      const running = startProcess(options.binary, args, {
        onStdoutLine: (line: string) => emit(parseStdoutLine(line)),
        onStderrLine: (line: string) => {
          if (line.trim()) log.debug({ url }, `yt-dlp: ${line.trim()}`)
          emit(parseStderrLine(line))
        },
        killGraceMs: options.killGraceMs,
      })
      const closed = running.closed.then((exit) => {
        log.debug({ url, code: exit.code }, `yt-dlp download of ${url} exited with ${exit.code}`)
        return exit
      })
      return {
        ...running,
        closed: cookieCopy ? closed.finally(() => rm(cookieCopy, { force: true })) : closed,
      }
    },
  }
}
