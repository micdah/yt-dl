import { useState } from 'react'
import { folderLabel, splitPlaylistSuffix } from '../../shared/names.ts'
import { useFolders } from '../data/queries.ts'
import {
  choiceFolder,
  type FolderChoice,
  type PlaylistLink,
  resolveFolderChoice,
  sameName,
} from '../lib/library.ts'
import type { PreviewState } from './useNameSuggestion.ts'

export interface FolderSuggestion {
  /** The text in the field. */
  value: string
  picked: string | null
  choice: FolderChoice
  playlist: PlaylistLink | undefined
  /** The on-disk folder the field resolves to; null is outside any folder. */
  folder: string | null
  setValue: (next: string, nextPicked: string | null) => void
  /** No folder is known yet; the server picks the uploader's unless the user picks one. */
  pending: boolean
  edited: boolean
  reset: () => void
  /** Sent only when edited; otherwise the job's own probe picks the uploader's folder. */
  request: string | null | undefined
}

/**
 * Folder field state for the download form (ADR 0009, 0013). It follows the preview's suggested
 * folder (the uploader's, or the playlist's) until the user edits it. An edit belongs to the URL
 * it was made for, so a URL change resets the field, and a preview that arrives late never
 * overwrites an edit. The field shows labels; `folder` is the on-disk folder it resolves to.
 */
export function useFolderSuggestion(url: string, preview: PreviewState): FolderSuggestion {
  const [edit, setEdit] = useState<{ url: string; value: string; picked: string | null } | null>(
    null,
  )
  const names = (useFolders().data?.folders ?? []).map((folder) => folder.name)
  const ready = preview.status === 'ready' ? preview.preview : null
  // undefined until the preview arrives; null means outside any folder.
  const suggested = ready ? ready.suggestedFolder : undefined
  const playlist: PlaylistLink | undefined =
    ready?.kind === 'playlist'
      ? { playlistId: ready.playlistId, linkable: ready.linkable }
      : undefined
  const touched = edit !== null && edit.url === url
  const value = touched ? edit.value : suggested ? folderLabel(suggested) : ''
  const picked = touched ? edit.picked : (suggested ?? null)
  // Untouched, the field is exactly the server's suggestion, even where labels would match others.
  const choice: FolderChoice =
    touched || suggested === undefined
      ? resolveFolderChoice(value, picked, names, playlist)
      : suggested === null
        ? { kind: 'root' }
        : {
            kind: names.some((name) => sameName(name, suggested)) ? 'existing' : 'new',
            name: suggested,
            playlistId: splitPlaylistSuffix(suggested).playlistId,
          }
  const folder = choiceFolder(choice)
  // Without a suggestion (still loading, or failed) any edit is a choice, clearing included.
  const edited = touched && (suggested === undefined || folder !== suggested)

  return {
    value,
    picked,
    choice,
    playlist,
    folder,
    setValue: (next: string, nextPicked: string | null): void =>
      setEdit({ url, value: next, picked: nextPicked }),
    pending: !touched && suggested === undefined,
    edited,
    reset: (): void => setEdit(null),
    request: edited ? folder : undefined,
  }
}
