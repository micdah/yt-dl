import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { libraryHref, routeHref, useFolderView, useRoute } from './useRoute.ts'

beforeEach(() => {
  window.location.hash = ''
})

describe('routes', () => {
  it('treats every library hash as the Library', () => {
    for (const hash of ['#/library', '#/library/no-folder', '#/library/folder/Blender']) {
      window.location.hash = hash
      expect(renderHook(() => useRoute()).result.current[0]).toBe('library')
    }
    window.location.hash = '#/'
    expect(renderHook(() => useRoute()).result.current[0]).toBe('downloads')
    expect(routeHref('library')).toBe('#/library')
  })

  it('round-trips folder views through the hash, encoding names', async () => {
    const { result } = renderHook(() => useFolderView())
    expect(result.current[0]).toEqual({ kind: 'all' })

    for (const view of [
      { kind: 'root' },
      { kind: 'folder', name: 'Rock & roll #1 / 100%' },
      { kind: 'all' },
    ] as const) {
      act(() => result.current[1](view))
      expect(window.location.hash).toBe(libraryHref(view))
      // jsdom fires hashchange asynchronously.
      await waitFor(() => expect(result.current[0]).toEqual(view))
    }
    expect(libraryHref({ kind: 'folder', name: 'A b' })).toBe('#/library/folder/A%20b')
  })

  it('shows every file for a badly encoded folder', () => {
    window.location.hash = '#/library/folder/%E0%A4%A'
    expect(renderHook(() => useFolderView()).result.current[0]).toEqual({ kind: 'all' })
  })
})
