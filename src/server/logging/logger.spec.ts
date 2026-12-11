import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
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
      // pino-roll checks the size between writes, so each line (half a file) gets its own write.
      for (let index = 0; index < 10; index++) {
        run.logger.info(`${label} ${index} ${'x'.repeat(500)}`)
        await sleep(25)
      }
      await run.close()
    }
    await write('first')
    await write('second')

    expect(await readdir(dir)).toHaveLength(2)
    // A run appends to the newest file first, so only the first run's oldest lines are gone.
    const lines = await linesOnDisk()
    expect(lines.at(-1)?.msg).toMatch(/^second 9 /)
    expect(lines.some((line) => line.msg.startsWith('first 0 '))).toBe(false)
    const seqs = lines.map((line) => line.seq)
    expect(seqs).toEqual(seqs.map((_, index) => 20 - seqs.length + 1 + index))
  })
})
