import { folderLabel, linkedFolderName, splitPlaylistSuffix } from '../../shared/names.ts'
import type { FileRef, LibraryFile, PlaylistEntry } from '../../shared/schemas/index.ts'

export type LibrarySort = 'name-asc' | 'name-desc' | 'newest' | 'oldest'

export const SORT_OPTIONS: { value: LibrarySort; label: string }[] = [
  { value: 'name-asc', label: 'Name A–Z' },
  { value: 'name-desc', label: 'Name Z–A' },
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
]

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true })

/** An embedded date tag that names a whole day, "YYYY-MM-DD". */
export function isFullDate(tag: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tag)) return false
  // Rejects tags like "0000-00-00" or "2014-02-30" from files tagged elsewhere.
  const day = new Date(`${tag}T00:00:00Z`)
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(tag)
}

/** The date files sort by and show: the upload date when tagged as a whole day, else Added (docs/design/README.md). */
export function fileDate(file: LibraryFile): { at: string; uploaded: boolean } {
  const tag = file.media?.date
  // In `createdAt`'s format so they compare as strings; shown with `formatDay`.
  if (tag && isFullDate(tag)) return { at: `${tag}T00:00:00.000Z`, uploaded: true }
  return { at: file.createdAt, uploaded: false }
}

export function sortFiles(files: readonly LibraryFile[], sort: LibrarySort): LibraryFile[] {
  // Files in different folders may share a name; the folder breaks the tie.
  const byName = (a: LibraryFile, b: LibraryFile): number =>
    collator.compare(a.name, b.name) || collator.compare(a.folder ?? '', b.folder ?? '')
  const byDate = (a: LibraryFile, b: LibraryFile): number =>
    fileDate(a).at.localeCompare(fileDate(b).at)
  const compare = {
    'name-asc': byName,
    'name-desc': (a: LibraryFile, b: LibraryFile): number => byName(b, a),
    newest: (a: LibraryFile, b: LibraryFile): number => byDate(b, a) || byName(a, b),
    oldest: (a: LibraryFile, b: LibraryFile): number => byDate(a, b) || byName(a, b),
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

/** Folder names sorted the way files are, wherever folders are listed (docs/design/README.md). */
export function sortFolderNames(names: readonly string[]): string[] {
  return [...names].sort(collator.compare)
}

/** A name the server's sanitiser rejects (ADR 0006): not empty, yet nothing but dots and spaces. */
export function isOnlyDots(name: string): boolean {
  return name.trim() !== '' && name.replace(/^[\s.]+|[\s.]+$/g, '') === ''
}

/** A library file as people read it: its folder's label, a slash, then its name. */
export function displayPath(file: FileRef): string {
  return file.folder === null ? file.name : `${folderLabel(file.folder)} / ${file.name}`
}

/** Identifies a file across folders, since a name is only unique within its folder (ADR 0009). */
export function fileKey(file: FileRef): string {
  return `${file.folder ?? ''}\n${file.name}`
}

export function sameName(a: string, b: string): boolean {
  return a.toLocaleLowerCase() === b.toLocaleLowerCase()
}

/** The folder a move lands in: an exact match, else a folder that differs by case only (ADR 0009). */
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

/** The playlist a folder field is filled in for (ADR 0013). */
export interface PlaylistLink {
  playlistId: string
  linkable: boolean
}

/** What a folder field saves into: no folder, an existing folder, or a new one (on-disk names). */
export type FolderChoice =
  | { kind: 'root' }
  | { kind: 'existing' | 'new'; name: string; playlistId: string | null }

/**
 * Resolves a folder field (ADR 0009, 0013). `picked` is the folder last picked from the list, so
 * folders shown with the same label stay apart. Typed text matches an on-disk name, exactly or by
 * case, then a label: for a playlist only the folder linked to it, which a new name is linked to
 * unless another folder already is; elsewhere the first folder by name with that label.
 */
export function resolveFolderChoice(
  text: string,
  picked: string | null,
  folders: readonly string[],
  playlist?: PlaylistLink,
): FolderChoice {
  const typed = text.trim()
  if (typed === '') return { kind: 'root' }
  const existing = (name: string): FolderChoice => ({
    kind: 'existing',
    name,
    playlistId: splitPlaylistSuffix(name).playlistId,
  })
  if (picked !== null && folders.includes(picked) && folderLabel(picked) === typed) {
    return existing(picked)
  }
  const onDisk =
    folders.find((name) => name === typed) ?? folders.find((name) => sameName(name, typed))
  if (onDisk) return existing(onDisk)
  const byLabel = sortFolderNames(folders).filter((name) => sameName(folderLabel(name), typed))
  if (!playlist) {
    const [first] = byLabel
    return first ? existing(first) : { kind: 'new', name: typed, playlistId: null }
  }
  const linkedTo = (name: string): boolean =>
    splitPlaylistSuffix(name).playlistId === playlist.playlistId
  const linked = byLabel.find(linkedTo)
  if (linked) return existing(linked)
  return playlist.linkable && !folders.some(linkedTo)
    ? {
        kind: 'new',
        name: linkedFolderName(typed, playlist.playlistId),
        playlistId: playlist.playlistId,
      }
    : { kind: 'new', name: typed, playlistId: null }
}

/** The on-disk folder a choice saves into; null for no folder. */
export function choiceFolder(choice: FolderChoice): string | null {
  return choice.kind === 'root' ? null : choice.name
}

/** Where a playlist's videos already are, seen from the folder about to be linked to it (ADR 0013). */
export interface PlaylistPlacement {
  /** Available videos in this folder. */
  here: number
  /** Available videos in other folders (null: outside any folder), most first. */
  elsewhere: { folder: string | null; count: number }[]
  /** Available videos not in the library: what a check would download. */
  missing: number
  unavailable: number
  /** A folder holding more of the playlist than this one: probably the one meant. */
  suspect: { folder: string; count: number } | null
}

export function playlistPlacement(
  entries: readonly PlaylistEntry[],
  folder: string,
): PlaylistPlacement {
  let here = 0
  let missing = 0
  let unavailable = 0
  const counts = new Map<string | null, number>()
  for (const entry of entries) {
    if (entry.unavailable) unavailable++
    else if (!entry.existingFile) missing++
    else if (entry.existingFile.folder === folder) here++
    else counts.set(entry.existingFile.folder, (counts.get(entry.existingFile.folder) ?? 0) + 1)
  }
  const elsewhere = [...counts]
    .map(([name, count]) => ({ folder: name, count }))
    .sort((a, b) => b.count - a.count || collator.compare(a.folder ?? '', b.folder ?? ''))
  // The root can't be linked, so it is never the folder meant.
  const top = elsewhere.find((other) => other.folder !== null)
  const suspect =
    top && top.folder !== null && top.count > here ? { folder: top.folder, count: top.count } : null
  return { here, elsewhere, missing, unavailable, suspect }
}
