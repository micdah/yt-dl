import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTempDirs, type TempDirs } from '../../test/support/tempDirs.ts'
import { runToCompletion, startProcess } from './process.ts'

const PROCESS_TREE = fileURLToPath(new URL('../../test/fakes/process-tree.mjs', import.meta.url))

let dirs: TempDirs
beforeEach(async () => {
  dirs = await createTempDirs()
})
afterEach(() => dirs.cleanup())

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function startTree(mode: 'normal' | 'stubborn', killGraceMs: number) {
  const pidFile = join(dirs.root, 'pids.json')
  const running = startProcess(PROCESS_TREE, [pidFile, mode], { killGraceMs })
  const pids = await vi.waitFor(
    async () => JSON.parse(await readFile(pidFile, 'utf8')) as { parent: number; child: number },
    { timeout: 5_000 },
  )
  return { running, pids }
}

describe('startProcess', () => {
  it('stops the whole process group, forked children included', async () => {
    const { running, pids } = await startTree('normal', 5_000)
    running.stop()
    expect((await running.closed).signal).toBe('SIGTERM')
    await vi.waitFor(() => expect(isAlive(pids.child)).toBe(false))
  })

  it('escalates to SIGKILL when SIGTERM is ignored', async () => {
    const { running, pids } = await startTree('stubborn', 200)
    running.stop()
    expect((await running.closed).signal).toBe('SIGKILL')
    await vi.waitFor(() => expect(isAlive(pids.child)).toBe(false))
  })

  it('kills at once on request', async () => {
    const { running } = await startTree('stubborn', 60_000)
    running.kill()
    expect((await running.closed).signal).toBe('SIGKILL')
  })

  it('reports a binary that cannot be started', async () => {
    const status = await startProcess(join(dirs.root, 'missing'), []).closed
    expect(status.code).toBeNull()
    expect(status.error).toMatch(/ENOENT/)
  })
})

describe('runToCompletion', () => {
  it('collects output and stops a run that exceeds its timeout', async () => {
    const run = await runToCompletion(process.execPath, ['-e', 'console.log("hi")'])
    expect(run).toMatchObject({ code: 0, stdout: 'hi', timedOut: false })

    const endless = await runToCompletion(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      timeoutMs: 100,
    })
    expect(endless.timedOut).toBe(true)
  })
})
