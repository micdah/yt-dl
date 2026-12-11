import {
  ActionIcon,
  Box,
  Button,
  Checkbox,
  Group,
  Image,
  Paper,
  Stack,
  Text,
  Tooltip,
} from '@mantine/core'
import {
  IconArrowBackUp,
  IconCircleCheck,
  IconDownload,
  IconFolder,
  IconLock,
  IconPencil,
  IconPlayerPlayFilled,
} from '@tabler/icons-react'
import { type ChangeEvent, type JSX, useState } from 'react'
import { MAX_BATCH_JOBS } from '../../shared/constants.ts'
import { folderLabel } from '../../shared/names.ts'
import type { PlaylistEntry, PlaylistProbe } from '../../shared/schemas/index.ts'
import { FolderInput } from '../components/FolderInput.tsx'
import { SuffixInput } from '../components/SuffixInput.tsx'
import { useCreateJobs, useFolders } from '../data/queries.ts'
import { formatDuration } from '../lib/format.ts'
import {
  choiceFolder,
  displayPath,
  type FolderChoice,
  isOnlyDots,
  resolveFolderChoice,
} from '../lib/library.ts'

/** A row's own folder field: its text and the folder last picked from the list. */
interface RowFolder {
  value: string
  picked: string | null
}

const isSelectable = (entry: PlaylistEntry): boolean => !entry.existingFile && !entry.unavailable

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
  const { playlist, folder: batchFolder, onQueued } = props
  const folderNames = (useFolders().data?.folders ?? []).map((folder) => folder.name)
  const selectable = playlist.entries.filter(isSelectable)
  const firstBatch = selectable.slice(0, MAX_BATCH_JOBS).map((entry) => entry.videoId)
  const [selected, setSelected] = useState(() => new Set(firstBatch))
  const [names, setNames] = useState<Record<string, string>>({})
  const [folders, setFolders] = useState<Record<string, RowFolder>>({})
  const [editing, setEditing] = useState<ReadonlySet<string>>(new Set())
  const [submitted, setSubmitted] = useState<PlaylistEntry[]>([])
  const createJobs = useCreateJobs()

  const nameOf = (entry: PlaylistEntry): string => names[entry.videoId] ?? entry.suggestedName
  const rowFolder = (entry: PlaylistEntry): RowFolder | undefined => folders[entry.videoId]
  const folderOf = (entry: PlaylistEntry): string | null => {
    const own = rowFolder(entry)
    // The batch field's text in a row means the batch folder, which may not exist yet.
    if (!own || (own.picked === null && own.value.trim() === props.folderText.trim())) {
      return batchFolder
    }
    return choiceFolder(resolveFolderChoice(own.value, own.picked, folderNames))
  }
  const folderTextOf = (entry: PlaylistEntry): string => rowFolder(entry)?.value ?? props.folderText
  const allSelected =
    firstBatch.length > 0 &&
    selected.size === firstBatch.length &&
    firstBatch.every((id) => selected.has(id))
  const tooMany = selected.size > MAX_BATCH_JOBS
  const badName = playlist.entries.some(
    (entry) =>
      selected.has(entry.videoId) && (isOnlyDots(nameOf(entry)) || isOnlyDots(folderTextOf(entry))),
  )
  const selectAllLabel =
    selectable.length > MAX_BATCH_JOBS
      ? `Select the first ${MAX_BATCH_JOBS} new (of ${selectable.length})`
      : `Select all new (${selectable.length})`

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
    const jobs = picked.map((entry) => {
      const name = nameOf(entry).trim()
      // As for a single video (docs/design/README.md): only a changed, non-empty name is sent.
      const customName = name === '' || name === entry.suggestedName ? undefined : name
      // Always sent: the preview already gave the folder, so the probe needn't pick one.
      return { url: entry.url, customName, folder: folderOf(entry) }
    })
    createJobs.mutate({ playlistTitle: playlist.title ?? undefined, jobs }, { onSuccess: onQueued })
  }

  return (
    <Stack gap="sm">
      <Checkbox
        label={selectAllLabel}
        checked={allSelected}
        indeterminate={selected.size > 0 && !allSelected}
        disabled={selectable.length === 0}
        onChange={(): void => setSelected(allSelected ? new Set() : new Set(firstBatch))}
      />
      <Paper withBorder radius="sm">
        <Box
          component="ul"
          m={0}
          p={0}
          mah={440}
          style={{ listStyle: 'none', overflowY: 'auto', overflowX: 'hidden' }}
          aria-label="Videos"
        >
          {playlist.entries.map((entry, index) => (
            <EntryRow
              key={entry.videoId}
              entry={entry}
              first={index === 0}
              checked={selected.has(entry.videoId)}
              onCheck={(on: boolean): void => toggle(entry.videoId, on)}
              name={nameOf(entry)}
              onName={(name: string): void =>
                setNames((current) => ({ ...current, [entry.videoId]: name }))
              }
              batchFolder={batchFolder}
              folder={folderOf(entry)}
              rowFolder={rowFolder(entry) ?? null}
              batchText={props.folderText}
              batchChoice={props.folderChoice}
              onFolder={(folder: RowFolder | null): void =>
                setFolders((current) => {
                  const { [entry.videoId]: _, ...others } = current
                  return folder === null ? others : { ...others, [entry.videoId]: folder }
                })
              }
              editing={editing.has(entry.videoId)}
              onEdit={(): void => setEditing((current) => new Set(current).add(entry.videoId))}
            />
          ))}
        </Box>
      </Paper>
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

/** The server numbers a batch's items ("Video 3: …"); name the video instead. */
function batchErrorMessage(message: string, submitted: PlaylistEntry[]): string {
  const match = /^Video (\d+): (.*)$/s.exec(message)
  const entry = match && submitted[Number(match[1]) - 1]
  return entry && match ? `“${entry.title ?? entry.videoId}”: ${match[2]}` : message
}

interface EntryRowProps {
  entry: PlaylistEntry
  first: boolean
  checked: boolean
  onCheck: (on: boolean) => void
  name: string
  onName: (name: string) => void
  /** On-disk folders; null is outside any folder. */
  batchFolder: string | null
  folder: string | null
  /** The row's own folder field, or null while it follows the batch. */
  rowFolder: RowFolder | null
  batchText: string
  batchChoice: FolderChoice
  /** null puts the row back in the batch folder. */
  onFolder: (folder: RowFolder | null) => void
  editing: boolean
  onEdit: () => void
}

function EntryRow(props: EntryRowProps): JSX.Element {
  const { entry, checked, name } = props
  const selectable = isSelectable(entry)
  const title = entry.title ?? entry.videoId
  const ownFolder = props.folder !== props.batchFolder
  const edited = name !== entry.suggestedName || ownFolder
  const duration = entry.durationSec != null ? formatDuration(entry.durationSec) : null
  const showEditor = props.editing && selectable

  return (
    <Box
      component="li"
      px="sm"
      py={8}
      style={{
        borderTop: props.first ? undefined : '1px solid var(--app-color-divider)',
        opacity: selectable ? undefined : 0.6,
      }}
    >
      <Group gap="sm" wrap="nowrap" align="flex-start">
        <Checkbox
          mt={2}
          aria-label={title}
          checked={checked}
          disabled={!selectable}
          onChange={(event: ChangeEvent<HTMLInputElement>): void =>
            props.onCheck(event.currentTarget.checked)
          }
        />
        <Thumbnail url={entry.thumbnailUrl} />
        <Box miw={0} style={{ flex: 1 }}>
          <Group gap="xs" wrap="nowrap" justify="space-between">
            <Text fz="sm" fw={500} truncate>
              {title}
              {edited && selectable && (
                <Text span c="var(--app-color-accent)" fz="xs" fw={400}>
                  {' '}
                  · edited
                </Text>
              )}
            </Text>
            {duration && (
              <Text fz="xs" c="var(--app-color-muted)" visibleFrom="sm" style={{ flex: 'none' }}>
                {duration}
              </Text>
            )}
          </Group>
          {!showEditor && <SecondLine {...props} duration={duration} />}
        </Box>
      </Group>
      {showEditor && <NameEditor {...props} />}
    </Box>
  )
}

function SecondLine(props: EntryRowProps & { duration: string | null }): JSX.Element {
  const { entry, name, duration } = props
  // On narrow screens the duration moves from the first line to here.
  const narrowDuration = duration && (
    <Text span fz="xs" c="var(--app-color-muted)" hiddenFrom="sm" style={{ flex: 'none' }}>
      {duration} ·{' '}
    </Text>
  )

  if (entry.existingFile) {
    return (
      <Group gap={4} wrap="nowrap" c="var(--app-color-muted)">
        <IconCircleCheck size={14} aria-hidden style={{ flex: 'none' }} />
        <Text fz="xs" truncate>
          In library as “{displayPath(entry.existingFile)}”
        </Text>
      </Group>
    )
  }
  if (entry.unavailable) {
    return (
      <Group gap={4} wrap="nowrap" c="var(--app-color-muted)">
        <IconLock size={14} aria-hidden style={{ flex: 'none' }} />
        <Text fz="xs">{entry.unavailable}</Text>
      </Group>
    )
  }
  return (
    <Group gap={4} wrap="nowrap">
      <Text fz="xs" c="var(--app-color-muted)" truncate>
        {narrowDuration}
        {props.folder !== props.batchFolder && (
          <Text span fz="xs" c="var(--app-color-accent)">
            <IconFolder size={12} style={{ verticalAlign: -1, marginRight: 3 }} aria-hidden />
            {props.folder === null ? 'No folder' : folderLabel(props.folder)} /{' '}
          </Text>
        )}
        {name.trim() || entry.suggestedName}
      </Text>
      <ActionIcon
        variant="subtle"
        color="gray"
        size="sm"
        aria-label={`Edit folder and file name for ${entry.title ?? entry.videoId}`}
        onClick={props.onEdit}
        style={{ flex: 'none' }}
      >
        <IconPencil size={14} />
      </ActionIcon>
    </Group>
  )
}

/** The row's folder and name fields, opened by its edit button. */
function NameEditor(props: EntryRowProps): JSX.Element {
  const { entry, name } = props
  const edited = name !== entry.suggestedName
  const title = entry.title ?? entry.videoId
  return (
    // The suffix is long, so narrow screens give the editor the full row.
    <Stack gap={6} mt={6} pl={{ base: 0, sm: 108 }}>
      <FolderInput
        ariaLabel={`Folder for ${title}`}
        value={props.rowFolder?.value ?? props.batchText}
        picked={props.rowFolder ? props.rowFolder.picked : props.batchFolder}
        choice={props.folder === props.batchFolder ? props.batchChoice : undefined}
        onChange={(value: string, picked: string | null): void => props.onFolder({ value, picked })}
        edited={props.folder !== props.batchFolder}
        onReset={(): void => props.onFolder(null)}
        resetLabel="Use the playlist's folder"
        error={isOnlyDots(props.rowFolder?.value ?? '') && "The folder name can't be only dots."}
      />
      <SuffixInput
        id={`playlist-name-${entry.videoId}`}
        ariaLabel={`File name for ${entry.title ?? entry.videoId}`}
        value={name}
        onChange={props.onName}
        suffix={entry.suffix}
        error={isOnlyDots(name) && "The file name can't be only dots."}
        autoFocus
        rightSection={
          edited && (
            <Tooltip label="Reset to suggested name">
              <ActionIcon
                variant="subtle"
                color="gray"
                aria-label="Reset to suggested name"
                onClick={(): void => props.onName(entry.suggestedName)}
              >
                <IconArrowBackUp size={16} />
              </ActionIcon>
            </Tooltip>
          )
        }
      />
    </Stack>
  )
}

function Thumbnail({ url }: { url: string | null }): JSX.Element {
  const box = { w: { base: 48, sm: 64 }, h: { base: 27, sm: 36 } }
  return (
    <Box {...box} style={{ flex: 'none', borderRadius: 3, overflow: 'hidden' }}>
      {url ? (
        <Image src={url} alt="" w="100%" h="100%" fit="cover" />
      ) : (
        <Box
          w="100%"
          h="100%"
          bg="blue.3"
          c="white"
          style={{ display: 'grid', placeItems: 'center' }}
        >
          <IconPlayerPlayFilled size={14} aria-hidden />
        </Box>
      )}
    </Box>
  )
}
