// Picks and wording for checking playlist-linked folders (ADR 0013).
import { MAX_BATCH_JOBS } from '../../shared/constants.ts'
import type { CheckFolderResponse, PlaylistEntry } from '../../shared/schemas/index.ts'

/** Ticked video ids, by on-disk folder name. */
export type FolderPicks = Readonly<Record<string, ReadonlySet<string>>>

const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`

/** The folder that has the video ticked, other than `except`; null when none has. */
export function claimOf(picks: FolderPicks, videoId: string, except?: string): string | null {
  for (const [folder, ids] of Object.entries(picks)) {
    if (folder !== except && ids.has(videoId)) return folder
  }
  return null
}

/**
 * Ticks a finished check's new videos, up to one batch. A video new in several playlists goes to
 * the first of `order` (folders by name), whatever order the checks finish in. Videos a person
 * ticked or unticked (`toggled`) are left as they are.
 */
export function assignDefaults(
  picks: FolderPicks,
  order: readonly string[],
  folder: string,
  entries: readonly PlaylistEntry[],
  toggled: ReadonlySet<string>,
): FolderPicks {
  const next: Record<string, ReadonlySet<string>> = { ...picks }
  const mine = new Set(next[folder])
  for (const entry of entries) {
    if (mine.size >= MAX_BATCH_JOBS) break
    const id = entry.videoId
    // A video the person ticked or unticked stays as they left it.
    if (toggled.has(id)) continue
    const owner = claimOf(next, id, folder)
    if (owner === null) {
      mine.add(id)
    } else if (order.indexOf(owner) > order.indexOf(folder)) {
      const theirs = new Set(next[owner])
      theirs.delete(id)
      next[owner] = theirs
      mine.add(id)
    }
  }
  next[folder] = mine
  return next
}

/** The entries a section's checkbox ticks: those no other folder has, up to one batch. */
export function pickable(
  picks: FolderPicks,
  folder: string,
  entries: readonly PlaylistEntry[],
): string[] {
  return entries
    .filter((entry) => claimOf(picks, entry.videoId, folder) === null)
    .slice(0, MAX_BATCH_JOBS)
    .map((entry) => entry.videoId)
}

/** "4 new · 1 still downloading · 6 already in library · 1 unavailable" */
export function countsLine(result: CheckFolderResponse): string {
  return [
    `${result.entries.length} new`,
    result.pending > 0 ? `${result.pending} still downloading` : null,
    `${result.inLibrary} already in library`,
    result.unavailable > 0 ? `${result.unavailable} unavailable` : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

export function totalVideos(result: CheckFolderResponse): number {
  return result.entries.length + result.pending + result.inLibrary + result.unavailable
}

/** Why there is nothing to download: a heading and a line under it. */
export function nothingNew(label: string, pending: number): { title: string; text: string } {
  return pending > 0
    ? {
        title: `No new videos for “${label}”`,
        text: `${plural(pending, 'video', 'videos')} from an earlier check ${pending === 1 ? 'is' : 'are'} still downloading.`,
      }
    : { title: `“${label}” is up to date`, text: 'Every video in the playlist is in the library.' }
}

export interface CheckTally {
  folders: number
  finished: number
  /** Distinct new videos across the finished checks. */
  newVideos: number
  /** Finished checks with new videos. */
  withNew: number
  upToDate: number
  failed: number
}

/** "Checking 4 playlists · 1 of 4 done", then what the checks found. */
export function statusLine(tally: CheckTally): string {
  if (tally.finished < tally.folders) {
    return `Checking ${tally.folders} playlists · ${tally.finished} of ${tally.folders} done`
  }
  return [
    `${plural(tally.folders, 'playlist', 'playlists')} checked`,
    tally.newVideos > 0
      ? `${plural(tally.newVideos, 'new video', 'new videos')} in ${plural(tally.withNew, 'folder', 'folders')}`
      : null,
    tally.upToDate > 0 ? `${tally.upToDate} up to date` : null,
    tally.failed > 0 ? `${tally.failed} couldn’t be checked` : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** "Queued 3 new videos into “Shorts”." or "…into 2 folders.", plus what a later check gets. */
export function queuedMessage(count: number, labels: readonly string[], waiting: number): string {
  const into = labels.length === 1 ? `“${labels[0]}”` : `${labels.length} folders`
  const more =
    waiting > 0
      ? ` ${waiting} more ${waiting === 1 ? 'is' : 'are'} waiting: check again when these are done.`
      : ''
  return `Queued ${plural(count, 'new video', 'new videos')} into ${into}.${more}`
}
