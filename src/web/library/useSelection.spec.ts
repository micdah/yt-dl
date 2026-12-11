import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { LibraryFile } from '../../shared/schemas/index.ts'
import { keysBetween, useSelection } from './useSelection.ts'

const file = (name: string, folder: string | null = null) => ({ folder, name }) as LibraryFile
const [a, b, c, d] = [file('a'), file('b'), file('c'), file('d')] as const

function setup(initial: LibraryFile[] = [a, b, c, d]) {
  const hook = renderHook(({ shown }) => useSelection(shown), {
    initialProps: { shown: initial },
  })
  const names = () => hook.result.current.files.map((each) => each.name)
  return { hook, names }
}

describe('keysBetween', () => {
  it('takes the keys between two keys inclusive, in either direction', () => {
    expect(keysBetween(['a', 'b', 'c', 'd'], 'c', 'a')).toEqual(['a', 'b', 'c'])
    expect(keysBetween(['a', 'b'], 'a', 'x')).toEqual([])
  })
})

describe('useSelection', () => {
  it('toggles files and lists them in shown order', () => {
    const { hook, names } = setup()
    act(() => hook.result.current.toggle(c))
    act(() => hook.result.current.toggle(a))
    expect(names()).toEqual(['a', 'c'])
    act(() => hook.result.current.toggle(c))
    expect(names()).toEqual(['a'])
  })

  it('applies the clicked file’s new state to the range from the anchor', () => {
    const { hook, names } = setup()
    act(() => hook.result.current.toggle(a))
    act(() => hook.result.current.selectRange(c))
    expect(names()).toEqual(['a', 'b', 'c'])

    // c is selected, so a range back to b unselects.
    act(() => hook.result.current.selectRange(b))
    expect(names()).toEqual(['a'])
  })

  it('toggles a single file when a range has no anchor', () => {
    const { hook, names } = setup()
    act(() => hook.result.current.selectRange(b))
    expect(names()).toEqual(['b'])
  })

  it('selects all shown files, replaces and clears', () => {
    const { hook, names } = setup()
    act(() => hook.result.current.selectAll())
    expect(names()).toEqual(['a', 'b', 'c', 'd'])
    act(() => hook.result.current.replace([d]))
    expect(names()).toEqual(['d'])
    expect(hook.result.current.anchor).toBeNull()
    act(() => hook.result.current.clear())
    expect(names()).toEqual([])
  })

  it('drops files that stop being shown, even if they come back', () => {
    const { hook, names } = setup()
    act(() => hook.result.current.selectAll())
    hook.rerender({ shown: [a, c] })
    expect(names()).toEqual(['a', 'c'])
    hook.rerender({ shown: [a, b, c, d] })
    expect(names()).toEqual(['a', 'c'])
  })

  it('tells apart files with the same name in different folders', () => {
    const other = file('a', 'Blender')
    const { hook, names } = setup([a, other])
    act(() => hook.result.current.toggle(other))
    expect(hook.result.current.has(a)).toBe(false)
    expect(names()).toEqual(['a'])
    expect(hook.result.current.files[0]?.folder).toBe('Blender')
  })
})
