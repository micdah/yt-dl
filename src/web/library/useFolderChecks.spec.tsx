import { act, renderHook, waitFor } from '@testing-library/react'
import { type ReactNode, StrictMode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { createMockClient } from '../../../test/support/mockClient.ts'
import { Providers } from '../../../test/support/render.tsx'
import type { CheckFolderResponse } from '../../shared/schemas/index.ts'
import { useFolderChecks } from './useFolderChecks.ts'

const result = (playlistId: string): CheckFolderResponse => ({
  playlistId,
  title: playlistId,
  uploader: null,
  entries: [],
  inLibrary: 0,
  pending: 0,
  unavailable: 0,
})

function setup(folders: readonly string[], strict = false) {
  const client = createMockClient()
  const pending = new Map<string, PromiseWithResolvers<CheckFolderResponse>>()
  const checkFolder = vi.spyOn(client, 'checkFolder').mockImplementation((folder: string) => {
    const deferred = Promise.withResolvers<CheckFolderResponse>()
    pending.set(folder, deferred)
    return deferred.promise
  })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Providers client={client}>{strict ? <StrictMode>{children}</StrictMode> : children}</Providers>
  )
  const hook = renderHook(() => useFolderChecks(folders), { wrapper })
  return { hook, checkFolder, pending }
}

describe('useFolderChecks', () => {
  it('checks two folders at a time, in order', async () => {
    const { hook, checkFolder, pending } = setup(['A', 'B', 'C'])
    await waitFor(() => expect(checkFolder).toHaveBeenCalledTimes(2))
    expect(checkFolder.mock.calls.map(([folder]) => folder)).toEqual(['A', 'B'])
    expect(hook.result.current.checks.get('C')).toEqual({ status: 'waiting' })

    await act(async () => pending.get('A')?.resolve(result('A')))
    await waitFor(() => expect(checkFolder).toHaveBeenCalledTimes(3))
    expect(hook.result.current.checks.get('A')).toEqual({ status: 'done', result: result('A') })
    expect(hook.result.current.checks.get('C')).toEqual({ status: 'checking' })
  })

  it('checks each folder once under StrictMode', async () => {
    const { checkFolder, pending } = setup(['A', 'B', 'C'], true)
    await waitFor(() => expect(checkFolder).toHaveBeenCalledTimes(2))
    await act(async () => {
      pending.get('A')?.resolve(result('A'))
      pending.get('B')?.resolve(result('B'))
    })
    await waitFor(() => expect(checkFolder).toHaveBeenCalledTimes(3))
    expect(checkFolder.mock.calls.map(([folder]) => folder)).toEqual(['A', 'B', 'C'])
  })

  it('retries a failed check', async () => {
    const { hook, checkFolder, pending } = setup(['A'])
    await waitFor(() => expect(checkFolder).toHaveBeenCalledTimes(1))
    await act(async () => pending.get('A')?.reject(new Error('Gone.')))
    expect(hook.result.current.checks.get('A')).toEqual({ status: 'failed', message: 'Gone.' })

    act(() => hook.result.current.retry('A'))
    await waitFor(() => expect(checkFolder).toHaveBeenCalledTimes(2))
    await act(async () => pending.get('A')?.resolve(result('A')))
    expect(hook.result.current.checks.get('A')?.status).toBe('done')
  })
})
