// The yt-dlp CLI behind a small interface (ADR 0001, 0006, 0008).
import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { type RunningProcess, runToCompletion, startProcess } from '../process.ts'
import { lastErrorLine, parseStderrLine, parseStdoutLine, type YtdlpEvent } from './output.ts'
import { ProbeError, type ProbeInfo, parseProbe } from './probe.ts'

export { ProbeError, type ProbeInfo } from './probe.ts'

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
    async probe(url: string, signal?: AbortSignal): Promise<ProbeInfo> {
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
        return parseProbe(run.stdout, url)
      } finally {
        if (cookieCopy) await rm(cookieCopy, { force: true })
      }
    },

    download(
      { url, jobDir }: DownloadRequest,
      onEvent: (event: YtdlpEvent) => void,
    ): RunningProcess {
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
          onStdoutLine: (line: string) => emit(parseStdoutLine(line)),
          onStderrLine: (line: string) => emit(parseStderrLine(line)),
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
