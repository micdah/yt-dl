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
  IconLock,
  IconPencil,
  IconPlayerPlayFilled,
} from '@tabler/icons-react'
import { useState } from 'react'
import { MAX_BATCH_JOBS, type PlaylistEntry, type PlaylistProbe } from '../../shared/api.ts'
import { SuffixInput } from '../components/SuffixInput.tsx'
import { useCreateJobs } from '../data/queries.ts'
import { formatDuration } from '../lib/format.ts'

const isSelectable = (entry: PlaylistEntry) => !entry.existingFile && !entry.unavailable
// What the server's sanitiser would reject (ADR 0007); an empty name means "infer".
const isInvalidName = (name: string) =>
  name.trim() !== '' && name.replace(/^[\s.]+|[\s.]+$/g, '') === ''

export function playlistCounts(playlist: PlaylistProbe) {
  const inLibrary = playlist.entries.filter((entry) => entry.existingFile).length
  const unavailable = playlist.entries.filter(
    (entry) => !entry.existingFile && entry.unavailable,
  ).length
  return { selectable: playlist.entries.length - inLibrary - unavailable, inLibrary, unavailable }
}

/**
 * The videos of a pasted playlist (ADR 0008): new videos start ticked, up to one batch's worth;
 * videos already in the library and unavailable ones are shown but can't be picked. The parent
 * remounts it per URL.
 */
export function PlaylistPicker(props: { playlist: PlaylistProbe; onQueued: () => void }) {
  const { playlist, onQueued } = props
  const selectable = playlist.entries.filter(isSelectable)
  const firstBatch = selectable.slice(0, MAX_BATCH_JOBS).map((entry) => entry.videoId)
  const [selected, setSelected] = useState(() => new Set(firstBatch))
  const [names, setNames] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState<ReadonlySet<string>>(new Set())
  const [submitted, setSubmitted] = useState<PlaylistEntry[]>([])
  const createJobs = useCreateJobs()

  const nameOf = (entry: PlaylistEntry) => names[entry.videoId] ?? entry.suggestedName
  const allSelected =
    firstBatch.length > 0 &&
    selected.size === firstBatch.length &&
    firstBatch.every((id) => selected.has(id))
  const tooMany = selected.size > MAX_BATCH_JOBS
  const badName = playlist.entries.some(
    (entry) => selected.has(entry.videoId) && isInvalidName(nameOf(entry)),
  )
  const selectAllLabel =
    selectable.length > MAX_BATCH_JOBS
      ? `Select the first ${MAX_BATCH_JOBS} new (of ${selectable.length})`
      : `Select all new (${selectable.length})`

  function toggle(videoId: string, on: boolean) {
    setSelected((current) => {
      const next = new Set(current)
      if (on) next.add(videoId)
      else next.delete(videoId)
      return next
    })
  }

  function submit() {
    const picked = playlist.entries.filter((entry) => selected.has(entry.videoId))
    setSubmitted(picked)
    const jobs = picked.map((entry) => {
      const name = nameOf(entry).trim()
      // As for a single video (ADR 0007): only a changed, non-empty name is sent.
      const customName = name === '' || name === entry.suggestedName ? undefined : name
      return { url: entry.url, customName }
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
        onChange={() => setSelected(allSelected ? new Set() : new Set(firstBatch))}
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
              onCheck={(on) => toggle(entry.videoId, on)}
              name={nameOf(entry)}
              onName={(name) => setNames((current) => ({ ...current, [entry.videoId]: name }))}
              editing={editing.has(entry.videoId)}
              onEdit={() => setEditing((current) => new Set(current).add(entry.videoId))}
            />
          ))}
        </Box>
      </Paper>
      {tooMany && (
        <Text c="red.9" fz="sm">
          Pick at most {MAX_BATCH_JOBS} videos at a time.
        </Text>
      )}
      {createJobs.error && (
        <Text c="red.9" fz="sm">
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
  editing: boolean
  onEdit: () => void
}

function EntryRow(props: EntryRowProps) {
  const { entry, checked, name } = props
  const selectable = isSelectable(entry)
  const title = entry.title ?? entry.videoId
  const edited = name !== entry.suggestedName
  const duration = entry.durationSec != null ? formatDuration(entry.durationSec) : null
  const showEditor = props.editing && selectable

  return (
    <Box
      component="li"
      px="sm"
      py={8}
      style={{
        borderTop: props.first ? undefined : '1px solid var(--mantine-color-gray-2)',
        opacity: selectable ? undefined : 0.6,
      }}
    >
      <Group gap="sm" wrap="nowrap" align="flex-start">
        <Checkbox
          mt={2}
          aria-label={title}
          checked={checked}
          disabled={!selectable}
          onChange={(event) => props.onCheck(event.currentTarget.checked)}
        />
        <Thumbnail url={entry.thumbnailUrl} />
        <Box miw={0} style={{ flex: 1 }}>
          <Group gap="xs" wrap="nowrap" justify="space-between">
            <Text fz="sm" fw={500} truncate>
              {title}
              {edited && selectable && (
                <Text span c="blue.9" fz="xs" fw={400}>
                  {' '}
                  · edited
                </Text>
              )}
            </Text>
            {duration && (
              <Text fz="xs" c="gray.7" visibleFrom="sm" style={{ flex: 'none' }}>
                {duration}
              </Text>
            )}
          </Group>
          {!showEditor && <SecondLine {...props} duration={duration} />}
        </Box>
      </Group>
      {showEditor && <NameEditor {...props} edited={edited} />}
    </Box>
  )
}

function SecondLine(props: EntryRowProps & { duration: string | null }) {
  const { entry, name, duration } = props
  // On narrow screens the duration moves from the first line to here.
  const narrowDuration = duration && (
    <Text span fz="xs" c="gray.7" hiddenFrom="sm" style={{ flex: 'none' }}>
      {duration} ·{' '}
    </Text>
  )

  if (entry.existingFile) {
    return (
      <Group gap={4} wrap="nowrap" c="gray.7">
        <IconCircleCheck size={14} aria-hidden style={{ flex: 'none' }} />
        <Text fz="xs" truncate>
          In library as “{entry.existingFile}”
        </Text>
      </Group>
    )
  }
  if (entry.unavailable) {
    return (
      <Group gap={4} wrap="nowrap" c="gray.7">
        <IconLock size={14} aria-hidden style={{ flex: 'none' }} />
        <Text fz="xs">{entry.unavailable}</Text>
      </Group>
    )
  }
  return (
    <Group gap={4} wrap="nowrap">
      <Text fz="xs" c="gray.7" truncate>
        {narrowDuration}
        {name.trim() || entry.suggestedName}
      </Text>
      <ActionIcon
        variant="subtle"
        color="gray"
        size="sm"
        aria-label={`Edit file name for ${entry.title ?? entry.videoId}`}
        onClick={props.onEdit}
        style={{ flex: 'none' }}
      >
        <IconPencil size={14} />
      </ActionIcon>
    </Group>
  )
}

/** The row's name field, opened by its edit button. */
function NameEditor(props: EntryRowProps & { edited: boolean }) {
  const { entry, name, edited } = props
  return (
    // The suffix is long, so narrow screens give the editor the full row.
    <Box mt={6} pl={{ base: 0, sm: 108 }}>
      <SuffixInput
        id={`playlist-name-${entry.videoId}`}
        ariaLabel={`File name for ${entry.title ?? entry.videoId}`}
        value={name}
        onChange={props.onName}
        suffix={entry.suffix}
        error={isInvalidName(name) && "The file name can't be only dots."}
        autoFocus
        rightSection={
          edited && (
            <Tooltip label="Reset to suggested name">
              <ActionIcon
                variant="subtle"
                color="gray"
                aria-label="Reset to suggested name"
                onClick={() => props.onName(entry.suggestedName)}
              >
                <IconArrowBackUp size={16} />
              </ActionIcon>
            </Tooltip>
          )
        }
      />
    </Box>
  )
}

function Thumbnail({ url }: { url: string | null }) {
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
