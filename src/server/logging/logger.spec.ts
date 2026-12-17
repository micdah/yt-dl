import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { logFiles, parseLine } from './files.ts'
import { createLogger, type LoggerOptions } from './logger.ts'

let dir: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'yt-dl-logger-'))
})
afterEach(() => rm(dir, { recursive: true, force: true }))

const open = (options: Partial<LoggerOptions> = {}) =>
  createLogger({ dir, level: 'info', stdout: false, ...options })

async function linesOnDisk() {
  const lines = []
  for (const file of logFiles(dir).reverse()) {
    for (const text of (await readFile(file, 'utf8')).split('\n')) {
      const line = parseLine(text)
      if (line) lines.push(line)
    }
  }
  return lines
}

describe('createLogger', () => {
  it('writes pino lines with sequence numbers, child bindings and serialized errors', async () => {
    const server = open()
    const jobs = server.logger.child({ area: 'jobs' })
    jobs.debug('not written at info level')
    jobs.info({ job: 'abc' }, 'Queued job')
    jobs.child({ req: 7 }).warn({ err: new Error('boom') }, 'Failed')
    await server.close()

    const lines = await linesOnDisk()
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatchObject({
      seq: 1,
      level: 30,
      area: 'jobs',
      job: 'abc',
      msg: 'Queued job',
    })
    expect(lines[1]).toMatchObject({ seq: 2, level: 40, area: 'jobs', req: 7, msg: 'Failed' })
    expect(lines[1]?.err).toMatchObject({ type: 'Error', message: 'boom' })
    expect(lines[0]?.time).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/)
    expect(server.newestSeq()).toBe(2)
    expect(server.recent.lines().map((text) => parseLine(text.trim())?.seq)).toEqual([1, 2])
  })

  it('continues the sequence numbers of an earlier run', async () => {
    const first = open()
    first.logger.info('one')
    first.logger.info('two')
    await first.close()

    const second = open()
    second.logger.info('three')
    await second.close()
    expect((await linesOnDisk()).map((line) => line.seq)).toEqual([1, 2, 3])
  })

  it('rotates by size and keeps only the newest files, also from earlier runs', async () => {
    const write = async (label: string) => {
      const run = open({ maxFileSize: '1k', keepFiles: 1 })
      // pino-roll checks the size after each write; waiting for every line (half a file) to reach
      // the disk before the next keeps the worker from batching two lines into one write.
      for (let index = 0; index < 10; index++) {
        const msg = `${label} ${index} ${'x'.repeat(500)}`
        run.logger.info(msg)
        await vi.waitFor(
          async () => expect((await linesOnDisk()).some((line) => line.msg === msg)).toBe(true),
          { timeout: 5_000, interval: 5 },
        )
      }
      await run.close()
    }
    await write('first')
    await write('second')

    // pino-roll keeps the active file plus at most keepFiles; whether the active one counts is timing.
    expect((await readdir(dir)).length).toBeLessThanOrEqual(2)
    const lines = await linesOnDisk()
    expect(lines.at(-1)?.msg).toMatch(/^second 9 /)
    expect(lines.some((line) => line.msg.startsWith('first 0 '))).toBe(false)
  })
})
