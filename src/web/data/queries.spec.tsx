import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { createMockClient } from '../../../test/support/mockClient.ts'
import { Providers } from '../../../test/support/render.tsx'
import { useJobs, useLibrary, useLibrarySync } from './queries.ts'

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
