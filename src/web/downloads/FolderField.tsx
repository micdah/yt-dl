import { FolderInput } from '../components/FolderInput.tsx'
import { isOnlyDots } from '../lib/library.ts'
import type { useFolderSuggestion } from './useFolderSuggestion.ts'

/** The download form's Folder field, for a single video or a playlist's batch (ADR 0015). */
export function FolderField({
  state,
  playlist = false,
}: {
  state: ReturnType<typeof useFolderSuggestion>
  playlist?: boolean
}) {
  const empty = state.folder.trim() === ''
  const description = state.pending
    ? 'Saved in a folder named after the uploader, unless you pick another.'
    : playlist
      ? `${empty ? 'Picked videos are saved outside any folder.' : 'Picked videos are saved here.'} Change one video’s folder with its edit button.`
      : empty
        ? 'Saved directly in the download folder, outside any folder.'
        : 'Pick a folder or type a new name. Clear it to save outside any folder.'
  return (
    <FolderInput
      label="Folder"
      description={description}
      value={state.folder}
      onChange={state.setFolder}
      pending={state.pending}
      edited={state.edited}
      onReset={state.reset}
      resetLabel={playlist ? "Reset to the playlist's uploader" : "Reset to the uploader's folder"}
      error={isOnlyDots(state.folder) && "The folder name can't be only dots."}
    />
  )
}
