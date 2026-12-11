// Reads log entries back for GET /api/logs (ADR 0019): polls from memory, pages from the files.
import { readFile } from 'node:fs/promises'
import type { LogEntry, LogLevel } from '../../shared/schemas/index.ts'
import { type LogLine, logFiles, parseLine } from './files.ts'

/** pino's numeric levels for the levels the API offers. */
const LEVEL_VALUE: Record<LogLevel, number> = { debug: 20, info: 30, warn: 40, error: 50 }

function levelOf(value: number): LogLevel {
  if (value >= LEVEL_VALUE.error) return 'error'
  if (value >= LEVEL_VALUE.warn) return 'warn'
  if (value >= LEVEL_VALUE.info) return 'info'
  return 'debug'
}

export function toEntry({ seq, level, time, msg, area, req, err, ...fields }: LogLine): LogEntry {
  const entry: LogEntry = { cursor: String(seq), time, level: levelOf(level), msg, fields }
  if (typeof area === 'string') entry.area = area
  if (typeof req === 'number') entry.req = req
  if (typeof err === 'object' && err !== null) {
    const { type, message, stack } = err as Record<string, unknown>
    entry.err = {
      type: String(type ?? 'Error'),
      message: String(message ?? ''),
      ...(typeof stack === 'string' ? { stack } : {}),
    }
  }
  return entry
}

export interface LogSource {
  dir: string
  recent: { lines(): readonly string[] }
  newestSeq: () => number
}

export interface LogsPageQuery {
  minLevel: LogLevel
  after?: string
  before?: string
  limit: number
}

export interface LogsPage {
  entries: LogEntry[]
  older: string | null
  newer: string
}

function cursorValue(cursor: string | undefined): number | undefined {
  if (cursor === undefined) return undefined
  const value = Number(cursor)
  return Number.isSafeInteger(value) ? value : undefined
}

/** Every line, newest first: unflushed ones from memory, then the files. */
async function* newestFirst(source: LogSource): AsyncGenerator<LogLine> {
  let oldestSeen = Number.POSITIVE_INFINITY
  const recent = source.recent.lines()
  for (let index = recent.length - 1; index >= 0; index--) {
    const line = parseLine(recent[index]?.trim() ?? '')
    if (!line) continue
    oldestSeen = line.seq
    yield line
  }
  for (const file of logFiles(source.dir)) {
    const text = await readFile(file, 'utf8').catch(() => '')
    const lines = text.split('\n')
    for (let index = lines.length - 1; index >= 0; index--) {
      const line = parseLine(lines[index] ?? '')
      if (line && line.seq < oldestSeen) yield line
    }
  }
}

export async function readLogs(source: LogSource, query: LogsPageQuery): Promise<LogsPage> {
  const min = LEVEL_VALUE[query.minLevel]
  const after = cursorValue(query.after)
  const newest = source.newestSeq()

  if (after !== undefined) {
    // Polls: everything since `after` is still in memory unless the viewer was away for long.
    const entries: LogEntry[] = []
    // Never echo a cursor ahead of the log, as after its files were replaced, so polls resync.
    let newer = newest
    for (const text of source.recent.lines()) {
      const line = parseLine(text.trim())
      if (!line || line.seq <= after || line.level < min) continue
      if (entries.length === query.limit) {
        newer = Number(entries.at(-1)?.cursor)
        break
      }
      entries.push(toEntry(line))
    }
    return { entries, older: null, newer: String(newer) }
  }

  const before = cursorValue(query.before) ?? Number.POSITIVE_INFINITY
  const page: LogLine[] = []
  let more = false
  for await (const line of newestFirst(source)) {
    if (line.seq >= before || line.level < min) continue
    if (page.length === query.limit) {
      more = true
      break
    }
    page.push(line)
  }
  page.reverse()
  return {
    entries: page.map(toEntry),
    older: more && page[0] ? String(page[0].seq) : null,
    newer: String(newest),
  }
}
