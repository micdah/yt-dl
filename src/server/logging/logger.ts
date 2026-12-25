// Server logging (ADR 0016): pino, rotated files via pino-roll, readable stdout via pino-pretty.
import { once } from 'node:events'
import { join } from 'node:path'
import pino, { type Logger } from 'pino'
import { lastSeqIn } from './files.ts'

export type { Logger }

/** The areas child loggers are bound to (`logger.child({ area })`). */
export type LogArea = 'server' | 'http' | 'jobs' | 'ytdlp' | 'library' | 'convert' | 'db'

/** Writes nothing; for tests and tools that need a logger but no log. */
export const silentLogger: Logger = pino({ enabled: false })

/** The newest serialized lines, kept in memory so polls never wait for the file worker. */
export class RecentLines {
  readonly #capacity: number
  #lines: string[] = []

  constructor(capacity = 2000) {
    this.#capacity = capacity
  }

  /** A pino destination: receives each serialized line. */
  write(line: string): void {
    this.#lines.push(line)
    if (this.#lines.length > this.#capacity * 1.5) this.#lines = this.#lines.slice(-this.#capacity)
  }

  /** Oldest first. */
  lines(): readonly string[] {
    return this.#lines
  }
}

export interface LoggerOptions {
  dir: string
  level: 'debug' | 'info'
  /** pino-roll size, e.g. `'5m'`. */
  maxFileSize?: string
  /** Rotated files kept besides the active one. */
  keepFiles?: number
  /** Pretty lines on stdout; off in tests. */
  stdout?: boolean
}

export interface ServerLogger {
  logger: Logger
  recent: RecentLines
  /** The newest sequence number written, `0` before the first entry. */
  newestSeq: () => number
  /** Ends the file and stdout transport and waits for it to flush. */
  close: () => Promise<void>
}

export function createLogger({
  dir,
  level,
  maxFileSize = '5m',
  keepFiles = 4,
  stdout = true,
}: LoggerOptions): ServerLogger {
  let seq = lastSeqIn(dir)
  const targets: pino.TransportTargetOptions[] = [
    {
      target: 'pino-roll',
      level,
      options: {
        file: join(dir, 'yt-dl'),
        extension: '.log',
        size: maxFileSize,
        // Without removeOtherLogFiles, files from earlier runs would never be deleted.
        limit: { count: keepFiles, removeOtherLogFiles: true },
        mkdir: true,
      },
    },
  ]
  if (stdout) {
    targets.push({
      target: 'pino-pretty',
      level,
      options: {
        destination: 1,
        singleLine: true,
        ignore: 'seq,area,req',
        messageFormat: '{area}{if req} #{req}{end} {msg}',
      },
    })
  }
  // Levels stay numeric (no formatters.level): multiple targets route lines by them.
  const transport = pino.transport({ targets })
  const recent = new RecentLines()
  const logger = pino(
    {
      level,
      base: null,
      timestamp: pino.stdTimeFunctions.isoTime,
      mixin: () => ({ seq: ++seq }),
    },
    pino.multistream([
      { level, stream: transport },
      { level, stream: recent },
    ]),
  )
  return {
    logger,
    recent,
    newestSeq: () => seq,
    close: async () => {
      const closed = once(transport, 'close')
      transport.end()
      await closed
    },
  }
}
