import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { lastSeqIn } from './files.ts'
import { type LogSource, readLogs } from './reader.ts'

const LEVELS = { debug: 20, info: 30, warn: 40, error: 50 } as const

/** A pino line as the app's logger writes it. */
function line(seq: number, level: keyof typeof LEVELS, extra: Record<string, unknown> = {}) {
  return JSON.stringify({
    level: LEVELS[level],
    time: new Date(Date.UTC(2026, 11, 11, 8, 0, seq)).toISOString(),
    area: 'jobs',
    seq,
    msg: `entry ${seq}`,
    ...extra,
  })
}

let dir: string
let recent: string[]

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'yt-dl-logs-'))
  recent = []
})
afterEach(() => rm(dir, { recursive: true, force: true }))

const source = (newest: number): LogSource => ({
  dir,
  recent: { lines: () => recent },
  newestSeq: () => newest,
})

/** Seqs 1-30 across three rotated files: 1-10 debug/info alternating, then info, with warnings. */
async function writeFiles() {
  const lines = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, index) => {
      const seq = from + index
      return line(seq, seq % 10 === 0 ? 'warn' : seq % 2 === 0 ? 'debug' : 'info')
    }).join('\n')
  await writeFile(join(dir, 'yt-dl.7.log'), `${lines(1, 10)}\n`)
  await writeFile(join(dir, 'yt-dl.8.log'), `${lines(11, 20)}\n`)
  // The active file's last line is torn, as when read mid-write.
  await writeFile(join(dir, 'yt-dl.9.log'), `${lines(21, 30)}\n{"level":30,"ti`)
  await writeFile(join(dir, 'unrelated.log'), 'not a log line\n')
}

const cursors = (entries: { cursor: string }[]) => entries.map((entry) => Number(entry.cursor))

describe('readLogs', () => {
  it('returns the newest page, oldest first, filtered by level', async () => {
    await writeFiles()
    const page = await readLogs(source(30), { minLevel: 'info', limit: 5 })
    expect(cursors(page.entries)).toEqual([23, 25, 27, 29, 30])
    expect(page.older).toBe('23')
    expect(page.newer).toBe('30')
  })

  it('pages back across rotated files until the oldest entry', async () => {
    await writeFiles()
    const seen: number[] = []
    let older: string | null = null
    do {
      const page = await readLogs(source(30), {
        minLevel: 'warn',
        before: older ?? undefined,
        limit: 2,
      })
      seen.unshift(...cursors(page.entries))
      older = page.older
    } while (older)
    expect(seen).toEqual([10, 20, 30])
  })

  it('reports no older page when everything fits', async () => {
    await writeFiles()
    const page = await readLogs(source(30), { minLevel: 'debug', limit: 500 })
    expect(page.entries).toHaveLength(30)
    expect(page.older).toBeNull()
  })

  it('answers polls from memory, including lines the files lack', async () => {
    await writeFiles()
    recent.push(`${line(30, 'warn')}\n`, `${line(31, 'debug')}\n`, `${line(32, 'error')}\n`)
    const poll = await readLogs(source(32), { minLevel: 'info', after: '30', limit: 200 })
    expect(cursors(poll.entries)).toEqual([32])
    expect(poll.newer).toBe('32')
    const latest = await readLogs(source(32), { minLevel: 'warn', limit: 2 })
    expect(cursors(latest.entries)).toEqual([30, 32])
  })

  it('advances the poll cursor past entries the filter hides', async () => {
    recent.push(line(5, 'debug'), line(6, 'debug'))
    const poll = await readLogs(source(6), { minLevel: 'info', after: '4', limit: 200 })
    expect(poll.entries).toEqual([])
    expect(poll.newer).toBe('6')
  })

  it('caps a poll at the limit and continues from the last entry returned', async () => {
    recent.push(line(1, 'info'), line(2, 'info'), line(3, 'info'))
    const poll = await readLogs(source(3), { minLevel: 'info', after: '0', limit: 2 })
    expect(cursors(poll.entries)).toEqual([1, 2])
    expect(poll.newer).toBe('2')
  })

  it('maps pino fields onto the entry', async () => {
    recent.push(
      line(1, 'error', {
        req: 142,
        err: { type: 'Error', message: 'boom', stack: 'Error: boom\n    at x' },
        job: 'abc',
        stderr: 'ERROR: private',
      }),
    )
    const [entry] = (await readLogs(source(1), { minLevel: 'debug', limit: 10 })).entries
    expect(entry).toEqual({
      cursor: '1',
      time: '2026-12-11T08:00:01.000Z',
      level: 'error',
      msg: 'entry 1',
      area: 'jobs',
      req: 142,
      err: { type: 'Error', message: 'boom', stack: 'Error: boom\n    at x' },
      fields: { job: 'abc', stderr: 'ERROR: private' },
    })
  })

  it('reads an empty or missing log directory as empty', async () => {
    const page = await readLogs(
      { ...source(0), dir: join(dir, 'missing') },
      { minLevel: 'info', limit: 10 },
    )
    expect(page).toEqual({ entries: [], older: null, newer: '0' })
  })
})

describe('lastSeqIn', () => {
  it('finds the newest sequence number, skipping a torn last line', async () => {
    await writeFiles()
    expect(lastSeqIn(dir)).toBe(30)
  })

  it('reads a large file from its end, past a torn last line', async () => {
    const lines = Array.from({ length: 3000 }, (_, index) =>
      line(index + 1, 'info', { pad: 'x'.repeat(80) }),
    )
    await writeFile(join(dir, 'yt-dl.1.log'), `${lines.join('\n')}\n{"level":30,"seq":30`)
    expect(lastSeqIn(dir)).toBe(3000)
  })

  it('starts at 0 without files', () => {
    expect(lastSeqIn(join(dir, 'missing'))).toBe(0)
  })
})
