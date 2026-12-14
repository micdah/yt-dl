import { Button, Checkbox, Group, Stack, Text } from '@mantine/core'
import { IconDownload } from '@tabler/icons-react'
import { type JSX, useState } from 'react'
import { MAX_BATCH_JOBS } from '../../shared/constants.ts'
import type { PlaylistEntry, PlaylistProbe } from '../../shared/schemas/index.ts'
import { EntryListBox, EntryRows } from '../components/EntryList.tsx'
import { useCreateJobs, useFolders } from '../data/queries.ts'
import type { FolderChoice } from '../lib/library.ts'
import {
  type BatchFolder,
  batchErrorMessage,
  firstBatch,
  hasBadName,
  isSelectable,
  jobFor,
  NO_EDITS,
  type PickEdits,
  selectAllLabel,
} from '../lib/picks.ts'

export interface PlaylistCounts {
  selectable: number
  inLibrary: number
  unavailable: number
}

export function playlistCounts(playlist: PlaylistProbe): PlaylistCounts {
  const inLibrary = playlist.entries.filter((entry) => entry.existingFile).length
  const unavailable = playlist.entries.filter(
    (entry) => !entry.existingFile && entry.unavailable,
  ).length
  return { selectable: playlist.entries.length - inLibrary - unavailable, inLibrary, unavailable }
}

/**
 * The videos of a pasted playlist (ADR 0007): new videos start ticked, up to one batch's worth;
 * videos already in the library and unavailable ones are shown but can't be picked. Each video
 * goes to the batch `folder` (on-disk; null is no folder) unless its row picks another (ADR 0009).
 * The parent remounts it per URL.
 */
export function PlaylistPicker(props: {
  playlist: PlaylistProbe
  folder: string | null
  /** The batch folder field's text, checked for names the server rejects. */
  folderText: string
  /** What the batch folder field resolves to, for rows that follow it. */
  folderChoice: FolderChoice
  onQueued: () => void
}): JSX.Element {
  const { playlist, onQueued } = props
  const folderNames = (useFolders().data?.folders ?? []).map((folder) => folder.name)
  const selectable = playlist.entries.filter(isSelectable)
  const first = firstBatch(playlist.entries)
  const [selected, setSelected] = useState(() => new Set(first))
  const [edits, setEdits] = useState<PickEdits>(NO_EDITS)
  const [submitted, setSubmitted] = useState<PlaylistEntry[]>([])
  const createJobs = useCreateJobs()
  const batch: BatchFolder = {
    folder: props.folder,
    text: props.folderText,
    choice: props.folderChoice,
  }

  const allSelected =
    first.length > 0 && selected.size === first.length && first.every((id) => selected.has(id))
  const tooMany = selected.size > MAX_BATCH_JOBS
  const badName = hasBadName(playlist.entries, selected, edits, batch)

  function toggle(videoId: string, on: boolean): void {
    setSelected((current) => {
      const next = new Set(current)
      if (on) next.add(videoId)
      else next.delete(videoId)
      return next
    })
  }

  function submit(): void {
    const picked = playlist.entries.filter((entry) => selected.has(entry.videoId))
    setSubmitted(picked)
    const jobs = picked.map((entry) => jobFor(edits, entry, batch, folderNames))
    createJobs.mutate({ playlistTitle: playlist.title ?? undefined, jobs }, { onSuccess: onQueued })
  }

  return (
    <Stack gap="sm">
      <Checkbox
        label={selectAllLabel(selectable.length)}
        checked={allSelected}
        indeterminate={selected.size > 0 && !allSelected}
        disabled={selectable.length === 0}
        onChange={(): void => setSelected(allSelected ? new Set() : new Set(first))}
      />
      <EntryListBox mah={440}>
        <EntryRows
          entries={playlist.entries}
          selected={selected}
          onToggle={toggle}
          edits={edits}
          onEdits={setEdits}
          batch={batch}
          folderNames={folderNames}
        />
      </EntryListBox>
      {tooMany && (
        <Text c="var(--app-color-error)" fz="sm">
          Pick at most {MAX_BATCH_JOBS} videos at a time.
        </Text>
      )}
      {createJobs.error && (
        <Text c="var(--app-color-error)" fz="sm">
          {batchErrorMessage(createJobs.error.message, submitted)}
        </Text>
      )}
      <Group justify="flex-end">
        <Button
          size="md"
          leftSection={<IconDownload size={18} />}
          disabled={selected.size === 0 || tooMany || badName}
          loading={createJobs.isPending}
          onClick={submit}
        >
          Download {selected.size} {selected.size === 1 ? 'video' : 'videos'}
        </Button>
      </Group>
    </Stack>
  )
}
