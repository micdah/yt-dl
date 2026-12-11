// Reads log entries back for GET /api/logs (ADR 0019): polls from memory, pages from the files.
import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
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

/**
 * A file's last `count` lines that `accepts` takes, oldest first. The file is streamed line by
 * line and only those lines are kept, so a large file is never held in memory whole.
 */
async function lastMatches(
  file: string,
  accepts: (line: LogLine) => boolean,
  count: number,
): Promise<LogLine[]> {
  const kept: LogLine[] = []
  const lines = createInterface({ input: createReadStream(file, 'utf8'), crlfDelay: Infinity })
  try {
    for await (const text of lines) {
      const line = parseLine(text)
      if (!line || !accepts(line)) continue
      kept.push(line)
      if (kept.length > count * 2) kept.splice(0, kept.length - count)
    }
  } catch {
    // Rotated away while being read: the newer files hold what matters.
  }
  return kept.slice(-count)
}

/** Up to `count` lines that `accepts` takes, newest first: unflushed ones from memory first. */
async function newestMatches(
  source: LogSource,
  accepts: (line: LogLine) => boolean,
  count: number,
): Promise<LogLine[]> {
  const found: LogLine[] = []
  let oldestInMemory = Number.POSITIVE_INFINITY
  const recent = source.recent.lines()
  for (let index = recent.length - 1; index >= 0 && found.length < count; index--) {
    const line = parseLine(recent[index]?.trim() ?? '')
    if (!line) continue
    oldestInMemory = line.seq
    if (accepts(line)) found.push(line)
  }
  for (const file of logFiles(source.dir)) {
    if (found.length >= count) break
    const older = (line: LogLine): boolean => line.seq < oldestInMemory && accepts(line)
    found.push(...(await lastMatches(file, older, count - found.length)).reverse())
  }
  return found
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
  // One more than a page, to tell whether anything older is left.
  const matches = await newestMatches(
    source,
    (line: LogLine): boolean => line.seq < before && line.level >= min,
    query.limit + 1,
  )
  const more = matches.length > query.limit
  const page = matches.slice(0, query.limit).reverse()
  return {
    entries: page.map(toEntry),
    older: more && page[0] ? String(page[0].seq) : null,
    newer: String(newest),
  }
}
