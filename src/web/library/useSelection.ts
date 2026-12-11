import { useCallback, useEffect, useMemo, useState } from 'react'
import type { LibraryFile } from '../../shared/schemas/index.ts'
import { fileKey } from '../lib/library.ts'

export interface Selection {
  /** The selected files, in the order they are shown. */
  files: LibraryFile[]
  has: (file: LibraryFile) => boolean
  /** The file a Shift-click range starts from: the last one clicked. */
  anchor: string | null
  toggle: (file: LibraryFile) => void
  /** Gives every file from the anchor through `file` the state `file` toggles to. */
  selectRange: (file: LibraryFile) => void
  /** The keys a Shift-click on `file` would change, or none without a usable anchor. */
  rangeKeys: (file: LibraryFile) => string[]
  selectAll: () => void
  /** Replaces the selection, e.g. with the files a bulk action couldn't handle. */
  replace: (files: readonly LibraryFile[]) => void
  clear: () => void
}

/** The keys from `from` through `to` in `order`, inclusive, in either direction. */
export function keysBetween(order: readonly string[], from: string, to: string): string[] {
  const start = order.indexOf(from)
  const end = order.indexOf(to)
  if (start < 0 || end < 0) return []
  return order.slice(Math.min(start, end), Math.max(start, end) + 1)
}

/** Multi-select over the shown files; only shown files can stay selected (docs/design/README.md). */
export function useSelection(shown: readonly LibraryFile[]): Selection {
  const [keys, setKeys] = useState<ReadonlySet<string>>(() => new Set())
  const [anchor, setAnchor] = useState<string | null>(null)
  const order = useMemo(() => shown.map(fileKey), [shown])

  // Files that stop being shown (deleted, moved or renamed) leave the selection.
  useEffect(() => {
    const visible = new Set(order)
    const kept = [...keys].filter((key) => visible.has(key))
    if (kept.length !== keys.size) setKeys(new Set(kept))
    if (anchor !== null && !visible.has(anchor)) setAnchor(null)
  }, [order, keys, anchor])

  const files = useMemo(() => shown.filter((file) => keys.has(fileKey(file))), [shown, keys])

  const toggle = useCallback((file: LibraryFile) => {
    const key = fileKey(file)
    setKeys((current) => {
      const next = new Set(current)
      if (!next.delete(key)) next.add(key)
      return next
    })
    setAnchor(key)
  }, [])

  const rangeKeys = useCallback(
    (file: LibraryFile) => (anchor === null ? [] : keysBetween(order, anchor, fileKey(file))),
    [anchor, order],
  )

  const selectRange = useCallback(
    (file: LibraryFile) => {
      const range = rangeKeys(file)
      if (range.length === 0) {
        toggle(file)
        return
      }
      const key = fileKey(file)
      setKeys((current) => {
        const select = !current.has(key)
        const next = new Set(current)
        for (const each of range) {
          if (select) next.add(each)
          else next.delete(each)
        }
        return next
      })
      setAnchor(key)
    },
    [rangeKeys, toggle],
  )

  const selectAll = useCallback(() => setKeys(new Set(order)), [order])
  const replace = useCallback((next: readonly LibraryFile[]) => {
    setKeys(new Set(next.map(fileKey)))
    setAnchor(null)
  }, [])
  const clear = useCallback(() => {
    setKeys(new Set())
    setAnchor(null)
  }, [])
  const has = useCallback((file: LibraryFile) => keys.has(fileKey(file)), [keys])

  return { files, has, anchor, toggle, selectRange, rangeKeys, selectAll, replace, clear }
}
