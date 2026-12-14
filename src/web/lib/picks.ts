// Picking a playlist's videos: the Downloads picker and the check dialog (ADR 0007, 0013).
import { MAX_BATCH_JOBS } from '../../shared/constants.ts'
import type { CreateJobRequest, PlaylistEntry } from '../../shared/schemas/index.ts'
import { choiceFolder, type FolderChoice, isOnlyDots, resolveFolderChoice } from './library.ts'

/** A row's own folder field: its text and the folder last picked from the list. */
export interface RowFolder {
  value: string
  picked: string | null
}

/** Per-video edits, by video id. */
export interface PickEdits {
  names: Readonly<Record<string, string>>
  folders: Readonly<Record<string, RowFolder>>
  editing: ReadonlySet<string>
}

export const NO_EDITS: PickEdits = { names: {}, folders: {}, editing: new Set() }

/** The folder a batch goes to, for rows that don't pick their own. */
export interface BatchFolder {
  /** On disk; null is outside any folder. */
  folder: string | null
  /** The batch folder field's text, which a row's field starts from. */
  text: string
  choice: FolderChoice
}

export const isSelectable = (entry: PlaylistEntry): boolean =>
  !entry.existingFile && !entry.unavailable

export function nameOf(edits: PickEdits, entry: PlaylistEntry): string {
  return edits.names[entry.videoId] ?? entry.suggestedName
}

export function folderOf(
  edits: PickEdits,
  entry: PlaylistEntry,
  batch: BatchFolder,
  folderNames: readonly string[],
): string | null {
  const own = edits.folders[entry.videoId]
  // The batch field's text in a row means the batch folder, which may not exist yet.
  if (!own || (own.picked === null && own.value.trim() === batch.text.trim())) return batch.folder
  return choiceFolder(resolveFolderChoice(own.value, own.picked, folderNames))
}

export function folderTextOf(edits: PickEdits, entry: PlaylistEntry, batch: BatchFolder): string {
  return edits.folders[entry.videoId]?.value ?? batch.text
}

/** A picked row whose name or folder the server would reject. */
export function hasBadName(
  entries: readonly PlaylistEntry[],
  selected: ReadonlySet<string>,
  edits: PickEdits,
  batch: BatchFolder,
): boolean {
  return entries.some(
    (entry) =>
      selected.has(entry.videoId) &&
      (isOnlyDots(nameOf(edits, entry)) || isOnlyDots(folderTextOf(edits, entry, batch))),
  )
}

export function jobFor(
  edits: PickEdits,
  entry: PlaylistEntry,
  batch: BatchFolder,
  folderNames: readonly string[],
): CreateJobRequest {
  const name = nameOf(edits, entry).trim()
  // As for a single video (docs/design/README.md): only a changed, non-empty name is sent.
  const customName = name === '' || name === entry.suggestedName ? undefined : name
  // Always sent: without it the server would pick the uploader's folder.
  return { url: entry.url, customName, folder: folderOf(edits, entry, batch, folderNames) }
}

/** The ids of the selectable entries one batch can hold, in order. */
export function firstBatch(entries: readonly PlaylistEntry[]): string[] {
  return entries
    .filter(isSelectable)
    .slice(0, MAX_BATCH_JOBS)
    .map((entry) => entry.videoId)
}

export function selectAllLabel(selectable: number): string {
  return selectable > MAX_BATCH_JOBS
    ? `Select the first ${MAX_BATCH_JOBS} new (of ${selectable})`
    : `Select all new (${selectable})`
}

/** The server numbers a batch's items ("Video 3: …"); name the video instead. */
export function batchErrorMessage(message: string, submitted: readonly PlaylistEntry[]): string {
  const match = /^Video (\d+): (.*)$/s.exec(message)
  const entry = match && submitted[Number(match[1]) - 1]
  return entry && match ? `“${entry.title ?? entry.videoId}”: ${match[2]}` : message
}
