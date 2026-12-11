import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { createMockClient } from '../../../test/support/mockClient.ts'
import { Providers } from '../../../test/support/render.tsx'
import type { ProbeResponse } from '../../shared/schemas/index.ts'
import { useNameSuggestion } from './useNameSuggestion.ts'

const BUNNY = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'
const ZOO = 'https://www.youtube.com/watch?v=jNQXAC9IVRw'

function setup(probe?: (url: string) => Promise<ProbeResponse>) {
  const base = createMockClient()
  const client = probe ? { ...base, probe } : base
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Providers client={client}>{children}</Providers>
  )
  return renderHook(({ url }) => useNameSuggestion(url, 0), {
    wrapper,
    initialProps: { url: '' },
  })
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

const probeResult = (videoId: string, suggestedName: string): ProbeResponse => ({
  kind: 'video',
  videoId,
  title: null,
  uploader: null,
  durationSec: null,
  thumbnailUrl: null,
  suggestedName,
  suffix: ` [${videoId}].mp4`,
  suggestedFolder: null,
  existingFile: null,
})

describe('useNameSuggestion', () => {
  it('prefills the suggestion and sends no custom name while it is unchanged', async () => {
    const { result, rerender } = setup()
    rerender({ url: BUNNY })

    await waitFor(() =>
      expect(result.current.name).toBe(
        'Blender - Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film',
      ),
    )
    expect(result.current.edited).toBe(false)
    expect(result.current.customName).toBeUndefined()
  })

  it('sends the trimmed name once edited, and nothing once cleared', async () => {
    const { result, rerender } = setup()
    rerender({ url: BUNNY })
    await waitFor(() => expect(result.current.preview.status).toBe('ready'))

    act(() => result.current.setName('  Big Buck Bunny 4K '))
    expect(result.current.edited).toBe(true)
    expect(result.current.customName).toBe('Big Buck Bunny 4K')

    act(() => result.current.reset())
    expect(result.current.edited).toBe(false)

    act(() => result.current.setName(''))
    expect(result.current.customName).toBeUndefined()
  })

  it('replaces an edited name with the new suggestion when the URL changes', async () => {
    const { result, rerender } = setup()
    rerender({ url: BUNNY })
    await waitFor(() => expect(result.current.preview.status).toBe('ready'))
    act(() => result.current.setName('My own name'))

    rerender({ url: ZOO })
    expect(result.current.name).toBe('')

    await waitFor(() => expect(result.current.name).toBe('jawed - Me at the zoo'))
    expect(result.current.edited).toBe(false)
  })

  it('ignores a probe response for a URL that is no longer current', async () => {
    const pending = new Map<string, ReturnType<typeof deferred<ProbeResponse>>>()
    const { result, rerender } = setup((url) => {
      const next = deferred<ProbeResponse>()
      pending.set(url, next)
      return next.promise
    })

    rerender({ url: BUNNY })
    await waitFor(() => expect(pending.has(BUNNY)).toBe(true))
    rerender({ url: ZOO })
    await waitFor(() => expect(pending.has(ZOO)).toBe(true))

    await act(async () => pending.get(ZOO)?.resolve(probeResult('jNQXAC9IVRw', 'Zoo')))
    await act(async () => pending.get(BUNNY)?.resolve(probeResult('aqz-KE-bpKQ', 'Bunny')))

    expect(result.current.name).toBe('Zoo')
  })

  it("stays idle and empty for something that isn't a URL", () => {
    const { result, rerender } = setup()
    rerender({ url: 'not a link' })
    expect(result.current.preview.status).toBe('idle')
    expect(result.current.name).toBe('')
  })
})
