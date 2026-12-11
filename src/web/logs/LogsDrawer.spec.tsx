import { screen, waitFor, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockClient } from '../../../test/support/mockClient.ts'
import { renderWithProviders } from '../../../test/support/render.tsx'
import type { LogEntry, LogLevel, LogsQuery, LogsResponse } from '../../shared/schemas/index.ts'
import { App } from '../App.tsx'
import type { ApiClient } from '../data/client.ts'

const RANK: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 }

/** A server log the test controls: entries are paged and filtered like the real one. */
function fakeLog({ debug = true, pageSize = 200 } = {}) {
  const entries: LogEntry[] = []
  const add = (level: LogLevel, msg: string, extra: Partial<LogEntry> = {}) => {
    entries.push({
      cursor: String(entries.length + 1),
      time: new Date(Date.UTC(2026, 11, 11, 8, 0, entries.length)).toISOString(),
      level,
      msg,
      area: 'jobs',
      fields: {},
      ...extra,
    })
  }
  const logs = vi.fn(async (query: LogsQuery): Promise<LogsResponse> => {
    const matching = entries.filter((entry) => RANK[entry.level] >= RANK[query.minLevel ?? 'info'])
    const newer = String(entries.length)
    if (query.after !== undefined) {
      return {
        entries: matching.filter((entry) => Number(entry.cursor) > Number(query.after)),
        older: null,
        newer,
        debug,
      }
    }
    const before = query.before === undefined ? Number.POSITIVE_INFINITY : Number(query.before)
    const earlier = matching.filter((entry) => Number(entry.cursor) < before)
    const limit = Math.min(pageSize, Number(query.limit ?? 200))
    const page = earlier.slice(-limit)
    return {
      entries: page,
      older: earlier.length > limit ? (page[0]?.cursor ?? null) : null,
      newer,
      debug,
    }
  })
  return { add, logs }
}

async function openLogs(log: ReturnType<typeof fakeLog>) {
  const client: ApiClient = { ...createMockClient(), logs: log.logs }
  renderWithProviders(<App />, client)
  const user = userEvent.setup()
  const [button] = screen.getAllByRole('button', { name: 'Server logs' })
  if (!button) throw new Error('The header has a logs button.')
  await user.click(button)
  const drawer = await screen.findByRole('complementary', { name: 'Server logs' })
  return { user, drawer: within(drawer) }
}

beforeEach(() => {
  localStorage.clear()
})

describe('server logs drawer', () => {
  it('opens from the header and lists the newest entries', async () => {
    const log = fakeLog()
    log.add('info', 'Listening on :8080', { area: 'server' })
    log.add('warn', 'Job 9c1e failed: Private video')
    const { drawer } = await openLogs(log)

    expect(await drawer.findByText('Listening on :8080')).toBeVisible()
    expect(drawer.getByText('Job 9c1e failed: Private video')).toBeVisible()
    expect(drawer.getByText('Start of the log · oldest kept entry')).toBeVisible()
    expect(screen.getAllByRole('button', { name: 'Server logs' })[0]).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('reloads with the chosen level, and offers Debug only when it is written', async () => {
    const log = fakeLog({ debug: false })
    log.add('info', 'Listening on :8080')
    log.add('error', 'Unexpected error')
    const { user, drawer } = await openLogs(log)

    await drawer.findByText('Listening on :8080')
    expect(drawer.queryByRole('radio', { name: 'Debug' })).toBeNull()
    expect(drawer.getByRole('radio', { name: 'Info' })).toBeChecked()

    await user.click(drawer.getByRole('radio', { name: 'Error' }))
    await waitFor(() => expect(drawer.queryByText('Listening on :8080')).toBeNull())
    expect(drawer.getByText('Unexpected error')).toBeVisible()
    expect(log.logs).toHaveBeenLastCalledWith({ minLevel: 'error', limit: 200 })
  })

  it("shows an entry's details and copies it", async () => {
    const log = fakeLog()
    log.add('error', 'Job 7b02 failed', {
      fields: { job: '7b02c1d4' },
      err: { type: 'Error', message: 'EACCES', stack: 'Error: EACCES\n    at rename' },
    })
    const { user, drawer } = await openLogs(log)
    const writeText = vi.spyOn(navigator.clipboard, 'writeText')

    await user.click(await drawer.findByRole('button', { name: /Job 7b02 failed/ }))
    expect(drawer.getByText('7b02c1d4')).toBeVisible()
    expect(drawer.getByText(/at rename/)).toBeVisible()
    await user.click(drawer.getByRole('button', { name: 'Copy entry' }))
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Job 7b02 failed'))
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('    job: 7b02c1d4'))
  })

  it('loads older entries above the newest page', async () => {
    const log = fakeLog({ pageSize: 2 })
    for (const n of [1, 2, 3, 4]) log.add('info', `Entry ${n}`)
    const { user, drawer } = await openLogs(log)

    await drawer.findByText('Entry 4')
    expect(drawer.queryByText('Entry 2')).toBeNull()
    await user.click(drawer.getByRole('button', { name: 'Load older' }))
    expect(await drawer.findByText('Entry 1')).toBeVisible()
    expect(drawer.getByText('Start of the log · oldest kept entry')).toBeVisible()
    const messages = drawer
      .getAllByText(/Entry \d$/)
      // The area also sits in front of the message, for the narrow layout.
      .map((element) => element.textContent?.replace(/^jobs · /, ''))
    expect(messages).toEqual(['Entry 1', 'Entry 2', 'Entry 3', 'Entry 4'])
  })

  it('holds new entries while paused and adds them on resume', async () => {
    const log = fakeLog()
    log.add('info', 'Listening on :8080')
    const { user, drawer } = await openLogs(log)
    await drawer.findByText('Listening on :8080')

    await user.click(drawer.getByRole('button', { name: 'Pause' }))
    log.add('info', 'Queued job 9c1e')
    expect(
      await drawer.findByText('Paused · 1 new entry waiting', {}, { timeout: 4000 }),
    ).toBeVisible()
    expect(drawer.queryByText('Queued job 9c1e')).toBeNull()

    await user.click(drawer.getByRole('button', { name: 'Resume' }))
    expect(drawer.getByText('Queued job 9c1e')).toBeVisible()
    expect(drawer.getByText('Live · checking every 2 s')).toBeVisible()
  })

  it("says when the server can't be reached", async () => {
    const log = fakeLog()
    log.logs.mockRejectedValue(new Error('offline'))
    const { drawer } = await openLogs(log)
    expect(await drawer.findByText(/Can’t reach the server/)).toBeVisible()
    expect(drawer.getByRole('button', { name: 'Retry now' })).toBeVisible()
  })

  it('closes with Escape while focus is inside', async () => {
    const log = fakeLog()
    log.add('info', 'Listening on :8080')
    const { user, drawer } = await openLogs(log)
    await user.click(await drawer.findByRole('radio', { name: 'Info' }))
    await user.keyboard('{Escape}')
    await waitFor(() =>
      expect(screen.queryByRole('complementary', { name: 'Server logs' })).toBeNull(),
    )
  })

  it('closes with its close button', async () => {
    const log = fakeLog()
    const { user, drawer } = await openLogs(log)
    await user.click(drawer.getByRole('button', { name: 'Close server logs' }))
    await waitFor(() =>
      expect(screen.queryByRole('complementary', { name: 'Server logs' })).toBeNull(),
    )
  })
})
