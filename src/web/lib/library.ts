import type { FileRef, LibraryFile } from '../../shared/api.ts'

export type LibrarySort = 'name-asc' | 'name-desc' | 'newest' | 'oldest'

export const SORT_OPTIONS: { value: LibrarySort; label: string }[] = [
  { value: 'name-asc', label: 'Name A–Z' },
  { value: 'name-desc', label: 'Name Z–A' },
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
]

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

export function sortFiles(files: readonly LibraryFile[], sort: LibrarySort): LibraryFile[] {
  // Files in different folders may share a name; the folder breaks the tie.
  const byName = (a: LibraryFile, b: LibraryFile) =>
    collator.compare(a.name, b.name) || collator.compare(a.folder ?? '', b.folder ?? '')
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

/** Folder names sorted the way files are, wherever folders are listed (ADR 0015). */
export function sortFolderNames(names: readonly string[]): string[] {
  return [...names].sort(collator.compare)
}

/** A name the server's sanitiser rejects (ADR 0007): not empty, yet nothing but dots and spaces. */
export function isOnlyDots(name: string): boolean {
  return name.trim() !== '' && name.replace(/^[\s.]+|[\s.]+$/g, '') === ''
}

/** A library file as people read it: its folder, a slash, then its name. */
export function displayPath(file: FileRef): string {
  return file.folder === null ? file.name : `${file.folder} / ${file.name}`
}

/** Identifies a file across folders, since a name is only unique within its folder (ADR 0015). */
export function fileKey(file: FileRef): string {
  return `${file.folder ?? ''}\n${file.name}`
}

export function sameName(a: string, b: string): boolean {
  return a.toLocaleLowerCase() === b.toLocaleLowerCase()
}

/** The folder a move lands in: an exact match, else a folder that differs by case only (ADR 0015). */
export function resolveFolder(target: string | null, folders: readonly string[]): string | null {
  if (target === null) return null
  return (
    folders.find((name) => name === target) ??
    folders.find((name) => sameName(name, target)) ??
    target
  )
}

/** The files a move to `target` would actually change. */
export function filesToMove(
  files: readonly LibraryFile[],
  target: string | null,
  folders: readonly string[],
): LibraryFile[] {
  const resolved = resolveFolder(target, folders)
  return files.filter((file) => file.folder !== resolved)
}
