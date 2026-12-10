import { folderLabel, splitPlaylistSuffix } from '../../shared/names.ts'
import { FolderInput } from '../components/FolderInput.tsx'
import { useFolders } from '../data/queries.ts'
import { isOnlyDots, sortFolderNames } from '../lib/library.ts'
import type { useFolderSuggestion } from './useFolderSuggestion.ts'

type FolderState = ReturnType<typeof useFolderSuggestion>

/** What saving a playlist into the chosen folder means for its link (ADR 0016). */
function playlistHint(state: FolderState, linkedFolder: string | undefined): string {
  const { choice, playlist } = state
  if (!playlist) return ''
  if (choice.kind === 'root') return 'Picked videos are saved outside any folder.'
  if (choice.playlistId === playlist.playlistId) {
    return choice.kind === 'new'
      ? 'A new folder, linked to this playlist: check it for new videos later from the Library.'
      : 'This folder is linked to this playlist.'
  }
  if (choice.playlistId)
    return 'This folder is linked to another playlist; its link stays as it is.'
  if (!playlist.linkable) return 'Only YouTube playlists can be linked to a folder.'
  if (linkedFolder) return `This playlist is already linked to “${folderLabel(linkedFolder)}”.`
  return choice.kind === 'new'
    ? 'Picked videos are saved here.'
    : 'An existing folder, so it isn’t linked. Type a new name to create a linked folder.'
}

/** The download form's Folder field, for a single video or a playlist's batch (ADR 0015, 0016). */
export function FolderField({ state }: { state: FolderState }) {
  const names = (useFolders().data?.folders ?? []).map((folder) => folder.name)
  const { playlist } = state
  const empty = state.choice.kind === 'root'
  const linkedFolder =
    playlist &&
    sortFolderNames(names).find(
      (name) => splitPlaylistSuffix(name).playlistId === playlist.playlistId,
    )
  const description = state.pending
    ? 'Saved in a folder named after the uploader, unless you pick another.'
    : playlist
      ? `${playlistHint(state, linkedFolder)} Change one video’s folder with its edit button.`
      : empty
        ? 'Saved directly in the download folder, outside any folder.'
        : 'Pick a folder or type a new name. Clear it to save outside any folder.'
  return (
    <FolderInput
      label="Folder"
      description={description}
      value={state.value}
      picked={state.picked}
      choice={state.choice}
      onChange={state.setValue}
      playlist={playlist}
      pending={state.pending}
      edited={state.edited}
      onReset={state.reset}
      resetLabel={playlist ? 'Reset to the playlist’s folder' : "Reset to the uploader's folder"}
      error={isOnlyDots(state.value) && "The folder name can't be only dots."}
    />
  )
}
