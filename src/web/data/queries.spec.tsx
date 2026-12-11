import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { createMockClient } from '../../../test/support/mockClient.ts'
import { Providers } from '../../../test/support/render.tsx'
import type { LibraryFile } from '../../shared/schemas/index.ts'
import { forEachFile, useJobs, useLibrary, useLibrarySync } from './queries.ts'

function setup() {
  const client = createMockClient()
  let jobsRev = 5
  let libraryRev = 5
  vi.spyOn(client, 'listJobs').mockImplementation(async () => ({
    jobs: [],
    slots: { used: 0, max: 3 },
    libraryRev: jobsRev,
  }))
  const listLibrary = vi
    .spyOn(client, 'listLibrary')
    .mockImplementation(async () => ({ files: [], libraryRev }))
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Providers client={client}>{children}</Providers>
  )
  const hook = renderHook(
    () => {
      useLibrarySync()
      return { jobs: useJobs(), library: useLibrary() }
    },
    { wrapper },
  )
  const bump = (rev: number) => {
    jobsRev = rev
    libraryRev = rev
  }
  return { hook, listLibrary, bump }
}

describe('useLibrarySync', () => {
  it('refetches the library only when the polled libraryRev differs from the loaded one', async () => {
    const { hook, listLibrary, bump } = setup()
    await waitFor(() => expect(hook.result.current.library.data?.libraryRev).toBe(5))

    await hook.result.current.jobs.refetch()
    expect(listLibrary).toHaveBeenCalledTimes(1)

    bump(6)
    await hook.result.current.jobs.refetch()
    await waitFor(() => expect(listLibrary).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(hook.result.current.library.data?.libraryRev).toBe(6))
  })
})

describe('forEachFile', () => {
  const file = (name: string) => ({ folder: null, name }) as LibraryFile

  it('runs one file at a time, reporting progress and every failure with its reason', async () => {
    const order: string[] = []
    let running = 0
    const progress: number[] = []
    const result = await forEachFile(
      [file('a'), file('b'), file('c')],
      async ({ name }) => {
        running += 1
        expect(running).toBe(1)
        order.push(name)
        await new Promise((resolve) => setTimeout(resolve, 1))
        running -= 1
        if (name === 'b') throw new Error('Name taken.')
      },
      (finished) => progress.push(finished),
    )
    expect(order).toEqual(['a', 'b', 'c'])
    expect(progress).toEqual([1, 2, 3])
    expect(result).toEqual({ done: 2, failed: [{ file: file('b'), message: 'Name taken.' }] })
  })
})
