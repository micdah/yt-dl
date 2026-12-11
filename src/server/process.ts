// Child processes in their own process group, so a cancel reaches forked children too (ADR 0001).
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

export interface ExitStatus {
  code: number | null
  signal: NodeJS.Signals | null
  /** Set when the process couldn't be started, e.g. a missing binary. */
  error?: string
}

export interface RunningProcess {
  /** SIGTERM to the whole group, escalating to SIGKILL after the grace period. */
  stop(): void
  /** SIGKILL to the whole group, now. */
  kill(): void
  /** Resolves on `close`: the process exited and its output streams are drained. */
  readonly closed: Promise<ExitStatus>
}

export interface StartOptions {
  onStdoutLine?: (line: string) => void
  onStderrLine?: (line: string) => void
  env?: NodeJS.ProcessEnv
  killGraceMs?: number
}

function signalGroup(pid: number | undefined, signal: NodeJS.Signals): void {
  if (pid === undefined) return
  try {
    process.kill(-pid, signal)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
  }
}

export function startProcess(
  command: string,
  args: readonly string[],
  options: StartOptions = {},
): RunningProcess {
  const child = spawn(command, args, {
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: options.env ?? process.env,
  })
  if (options.onStdoutLine)
    createInterface({ input: child.stdout }).on('line', options.onStdoutLine)
  else child.stdout.resume()
  if (options.onStderrLine)
    createInterface({ input: child.stderr }).on('line', options.onStderrLine)
  else child.stderr.resume()

  let escalation: NodeJS.Timeout | undefined
  const closed = new Promise<ExitStatus>((resolve) => {
    child.on('error', (error) => resolve({ code: null, signal: null, error: error.message }))
    child.on('close', (code, signal) => {
      clearTimeout(escalation)
      resolve({ code, signal })
    })
  })

  return {
    closed,
    stop(): void {
      if (escalation) return
      signalGroup(child.pid, 'SIGTERM')
      escalation = setTimeout(
        () => signalGroup(child.pid, 'SIGKILL'),
        options.killGraceMs ?? 10_000,
      )
      escalation.unref()
    },
    kill(): void {
      clearTimeout(escalation)
      signalGroup(child.pid, 'SIGKILL')
    },
  }
}

export interface CollectedRun extends ExitStatus {
  stdout: string
  stderr: string
  timedOut: boolean
}

/** Runs to completion and collects output; stops the process if it exceeds `timeoutMs`. */
export async function runToCompletion(
  command: string,
  args: readonly string[],
  options: { timeoutMs?: number; signal?: AbortSignal; env?: NodeJS.ProcessEnv } = {},
): Promise<CollectedRun> {
  const stdout: string[] = []
  const stderr: string[] = []
  const running = startProcess(command, args, {
    env: options.env,
    onStdoutLine: (line: string) => stdout.push(line),
    onStderrLine: (line: string) => stderr.push(line),
    killGraceMs: 2_000,
  })
  let timedOut = false
  const timer =
    options.timeoutMs === undefined
      ? undefined
      : setTimeout(() => {
          timedOut = true
          running.stop()
        }, options.timeoutMs)
  const onAbort = (): void => running.stop()
  options.signal?.addEventListener('abort', onAbort, { once: true })
  try {
    const status = await running.closed
    return { ...status, stdout: stdout.join('\n'), stderr: stderr.join('\n'), timedOut }
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', onAbort)
  }
}
