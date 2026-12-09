import type { LibraryFile } from '../../shared/api.ts'

export type LibrarySort = 'name-asc' | 'name-desc' | 'newest' | 'oldest'

export const SORT_OPTIONS: { value: LibrarySort; label: string }[] = [
  { value: 'name-asc', label: 'Name A–Z' },
  { value: 'name-desc', label: 'Name Z–A' },
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
]

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

export function sortFiles(files: readonly LibraryFile[], sort: LibrarySort): LibraryFile[] {
  const byName = (a: LibraryFile, b: LibraryFile) => collator.compare(a.name, b.name)
  const byDate = (a: LibraryFile, b: LibraryFile) => a.createdAt.localeCompare(b.createdAt)
  const compare = {
    'name-asc': byName,
    'name-desc': (a: LibraryFile, b: LibraryFile) => byName(b, a),
    newest: (a: LibraryFile, b: LibraryFile) => byDate(b, a) || byName(a, b),
    oldest: (a: LibraryFile, b: LibraryFile) => byDate(a, b) || byName(a, b),
  }[sort]
  return [...files].sort(compare)
}

export function filterFiles(files: readonly LibraryFile[], query: string): LibraryFile[] {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return [...files]
  return files.filter((file) => file.name.toLocaleLowerCase().includes(needle))
}

export function totalSize(files: readonly LibraryFile[]): number {
  return files.reduce((sum, file) => sum + file.size, 0)
}
