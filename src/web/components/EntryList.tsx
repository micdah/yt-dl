import { ActionIcon, Box, Checkbox, Group, Image, Paper, Stack, Text, Tooltip } from '@mantine/core'
import {
  IconArrowBackUp,
  IconArrowRight,
  IconCircleCheck,
  IconFolder,
  IconLock,
  IconPencil,
  IconPlayerPlayFilled,
} from '@tabler/icons-react'
import type { ChangeEvent, JSX, ReactNode } from 'react'
import { folderLabel } from '../../shared/names.ts'
import type { PlaylistEntry } from '../../shared/schemas/index.ts'
import { formatDuration } from '../lib/format.ts'
import { displayPath, type FolderChoice, isOnlyDots } from '../lib/library.ts'
import {
  type BatchFolder,
  folderOf,
  isSelectable,
  nameOf,
  type PickEdits,
  type RowFolder,
} from '../lib/picks.ts'
import { FolderInput } from './FolderInput.tsx'
import { SuffixInput } from './SuffixInput.tsx'

/** The bordered box that scrolls a playlist's rows on its own. */
export function EntryListBox(props: {
  children: ReactNode
  mah?: number
  label?: string
}): JSX.Element {
  return (
    <Paper
      withBorder
      radius="sm"
      style={{ minHeight: 0, display: 'flex', flexDirection: 'column' }}
    >
      <Box
        component="ul"
        m={0}
        p={0}
        mah={props.mah}
        style={{ listStyle: 'none', overflowY: 'auto', overflowX: 'hidden' }}
        aria-label={props.label ?? 'Videos'}
      >
        {props.children}
      </Box>
    </Paper>
  )
}

export interface EntryRowsProps {
  entries: readonly PlaylistEntry[]
  selected: ReadonlySet<string>
  onToggle: (videoId: string, on: boolean) => void
  edits: PickEdits
  onEdits: (update: (edits: PickEdits) => PickEdits) => void
  batch: BatchFolder
  /** On-disk folder names, for rows that pick their own. */
  folderNames: readonly string[]
  /** Why a row can't be picked here, shown in place of its file name; null when it can. */
  blockedBy?: (entry: PlaylistEntry) => string | null
}

/** A playlist's rows: checkbox, thumbnail, title, and the file name with its folder and name editor. */
export function EntryRows(props: EntryRowsProps): JSX.Element {
  const { edits, onEdits, batch } = props
  return (
    <>
      {props.entries.map((entry, index) => {
        const id = entry.videoId
        const blocked = props.blockedBy?.(entry) ?? null
        return (
          <EntryRow
            key={id}
            entry={entry}
            first={index === 0}
            selectable={blocked === null ? isSelectable(entry) : false}
            note={blocked}
            checked={props.selected.has(id)}
            onCheck={(on: boolean): void => props.onToggle(id, on)}
            name={nameOf(edits, entry)}
            onName={(name: string): void =>
              onEdits((current) => ({ ...current, names: { ...current.names, [id]: name } }))
            }
            batchFolder={batch.folder}
            folder={folderOf(edits, entry, batch, props.folderNames)}
            rowFolder={edits.folders[id] ?? null}
            batchText={batch.text}
            batchChoice={batch.choice}
            onFolder={(folder: RowFolder | null): void =>
              onEdits((current) => {
                const { [id]: _, ...others } = current.folders
                return {
                  ...current,
                  folders: folder === null ? others : { ...others, [id]: folder },
                }
              })
            }
            editing={edits.editing.has(id)}
            onEdit={(): void =>
              onEdits((current) => ({ ...current, editing: new Set(current.editing).add(id) }))
            }
          />
        )
      })}
    </>
  )
}

interface EntryRowProps {
  entry: PlaylistEntry
  first: boolean
  selectable: boolean
  /** Replaces the second line of a row that can't be picked here. */
  note: ReactNode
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
  const { entry, checked, name, selectable } = props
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

  if (props.note) {
    return (
      <Group gap={4} wrap="nowrap" c="var(--app-color-muted)">
        <IconArrowRight size={14} aria-hidden style={{ flex: 'none' }} />
        <Text fz="xs" truncate>
          {props.note}
        </Text>
      </Group>
    )
  }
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
