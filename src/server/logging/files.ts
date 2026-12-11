// The log files pino-roll writes (`yt-dl.<n>.log`) and the pino lines in them (ADR 0019).
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const FILE_NAME = /^yt-dl\.(\d+)\.log$/

/** A pino line as this app writes it: `seq` comes from the logger's mixin. */
export interface LogLine {
  seq: number
  level: number
  time: string
  msg: string
  [key: string]: unknown
}

/** The log files, newest first. */
export function logFiles(dir: string): string[] {
  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    return []
  }
  return names
    .map((name) => ({ name, n: Number(FILE_NAME.exec(name)?.[1]) }))
    .filter(({ n }) => Number.isInteger(n))
    .sort((a, b) => b.n - a.n)
    .map(({ name }) => join(dir, name))
}

/** pino's level numbers, also for a line whose `level` a logged field replaced with a label. */
const LEVEL_NUMBERS: Record<string, number> = {
  trace: 10,
  debug: 20,
  info: 30,
  warn: 40,
  error: 50,
  fatal: 60,
}

/** Parses one line; `null` for a torn or foreign line. */
export function parseLine(text: string): LogLine | null {
  if (!text) return null
  try {
    const value: unknown = JSON.parse(text)
    if (typeof value !== 'object' || value === null) return null
    const line = value as Partial<LogLine> & { level?: unknown }
    const level = typeof line.level === 'string' ? LEVEL_NUMBERS[line.level] : line.level
    if (typeof line.seq !== 'number' || typeof level !== 'number') return null
    return { ...line, level } as LogLine
  } catch {
    return null
  }
}

/** The newest sequence number on disk, so a restarted server continues after it. */
export function lastSeqIn(dir: string): number {
  for (const file of logFiles(dir)) {
    const lines = readFileSync(file, 'utf8').split('\n')
    for (let index = lines.length - 1; index >= 0; index--) {
      const line = parseLine(lines[index] ?? '')
      if (line) return line.seq
    }
  }
  return 0
}
