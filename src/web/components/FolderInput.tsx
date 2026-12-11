import {
  ActionIcon,
  Autocomplete,
  Badge,
  type ComboboxGenericItem,
  type ComboboxItem,
  type ComboboxLikeRenderOptionInput,
  type ComboboxParsedItem,
  Group,
  type OptionsFilter,
  Text,
  Tooltip,
} from '@mantine/core'
import { IconArrowBackUp, IconFolder, IconFolderOff } from '@tabler/icons-react'
import { type JSX, type ReactNode, useRef } from 'react'
import { folderLabel, splitPlaylistSuffix } from '../../shared/names.ts'
import { useFolders } from '../data/queries.ts'
import {
  type FolderChoice,
  type PlaylistLink,
  resolveFolderChoice,
  sameName,
  sortFolderNames,
} from '../lib/library.ts'
import { IconFolderPlaylist } from './IconFolderPlaylist.tsx'

/** Typing filters; a value that already names a folder lists them all, so the list stays browsable. */
const folderFilter: OptionsFilter = ({
  options,
  search,
}: Parameters<OptionsFilter>[0]): ComboboxParsedItem[] => {
  const items = options as ComboboxItem[]
  const query = search.trim()
  if (query === '' || items.some((item) => sameName(item.label, query))) return items
  return items.filter((item) => item.label.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
}

export interface FolderInputProps {
  /** The text in the field: a folder's label, or a new name. */
  value: string
  /** The folder last picked from the list, which tells folders with the same label apart. */
  picked?: string | null
  onChange: (value: string, picked: string | null) => void
  /** What the field resolves to, when the caller decides it; otherwise resolved from the text. */
  choice?: FolderChoice
  /** The playlist being downloaded, so the field can show what gets linked (ADR 0013). */
  playlist?: PlaylistLink
  label?: ReactNode
  /** Accessible name when there is no visible label. */
  ariaLabel?: string
  description?: ReactNode
  error?: ReactNode
  /** No folder is known yet: the server picks the uploader's (ADR 0009). */
  pending?: boolean
  edited?: boolean
  onReset?: () => void
  resetLabel?: string
  autoFocus?: boolean
  disabled?: boolean
}

/**
 * A folder field with the existing folders as suggestions (ADR 0009), shown by their labels
 * (ADR 0013). An empty value means no folder; a name that matches no folder is marked as new,
 * since saving there creates it, and as linked when it will be linked to the playlist.
 */
export function FolderInput(props: FolderInputProps): JSX.Element {
  const names = sortFolderNames((useFolders().data?.folders ?? []).map((folder) => folder.name))
  const pickedRef = useRef<string | null>(null)
  const choice =
    props.choice ?? resolveFolderChoice(props.value, props.picked ?? null, names, props.playlist)
  const isNew = choice.kind === 'new' && !props.pending
  const linked =
    props.playlist !== undefined &&
    choice.kind !== 'root' &&
    choice.playlistId === props.playlist.playlistId &&
    !props.pending
  const showReset = Boolean(props.edited && props.onReset)
  const empty = choice.kind === 'root' && !props.pending
  const optionNote = (name: string): string | null => {
    const { playlistId } = splitPlaylistSuffix(name)
    if (!props.playlist || !playlistId) return null
    return playlistId === props.playlist.playlistId ? 'This playlist' : 'Another playlist'
  }

  return (
    <Autocomplete
      label={
        props.label && (
          <>
            {props.label}
            {props.edited && (
              <Text span c="var(--app-color-accent)" fz="xs" fw={400}>
                {' '}
                · edited
              </Text>
            )}
          </>
        )
      }
      aria-label={props.ariaLabel}
      description={props.description}
      error={props.error}
      placeholder={props.pending ? "Uploader's folder" : 'No folder'}
      leftSection={
        empty ? (
          <IconFolderOff size={16} />
        ) : choice.kind !== 'root' && choice.playlistId ? (
          <IconFolderPlaylist size={16} color="var(--app-color-accent-icon)" />
        ) : (
          <IconFolder size={16} />
        )
      }
      data={names.map((name) => ({ value: name, label: folderLabel(name) }))}
      filter={folderFilter}
      renderOption={({
        option,
      }: ComboboxLikeRenderOptionInput<ComboboxGenericItem>): JSX.Element => {
        const note = optionNote(option.value)
        return (
          <Group gap={8} wrap="nowrap" w="100%">
            {splitPlaylistSuffix(option.value).playlistId ? (
              <IconFolderPlaylist size={16} color="var(--app-color-accent-icon)" />
            ) : (
              <IconFolder size={16} />
            )}
            <Text fz="sm" truncate style={{ flex: 1 }}>
              {folderLabel(option.value)}
            </Text>
            {note && (
              <Text fz="xs" c="var(--app-color-muted)" style={{ flex: 'none' }}>
                {note}
              </Text>
            )}
          </Group>
        )
      }}
      value={props.value}
      onOptionSubmit={(name: string): void => {
        pickedRef.current = name
      }}
      onChange={(value: string): void => {
        // Mantine reports a picked option's label right after onOptionSubmit.
        const picked = pickedRef.current
        pickedRef.current = null
        props.onChange(value, picked)
      }}
      autoFocus={props.autoFocus}
      disabled={props.disabled}
      rightSectionWidth={(isNew ? 96 : 0) + (linked ? 82 : 0) + (showReset ? 36 : 0) || undefined}
      rightSectionPointerEvents="all"
      rightSection={
        (isNew || linked || showReset) && (
          <Group gap={4} wrap="nowrap" justify="flex-end" pr={4} w="100%">
            {isNew && (
              <Badge
                size="sm"
                variant="light"
                color="teal"
                c="var(--app-color-teal)"
                tt="none"
                style={{ flex: 'none' }}
              >
                New folder
              </Badge>
            )}
            {linked && (
              <Badge
                size="sm"
                variant="light"
                color="blue"
                c="var(--app-color-accent)"
                tt="none"
                leftSection={<IconFolderPlaylist size={12} />}
                style={{ flex: 'none' }}
              >
                Linked
              </Badge>
            )}
            {showReset && (
              <Tooltip label={props.resetLabel}>
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  aria-label={props.resetLabel}
                  onClick={props.onReset}
                >
                  <IconArrowBackUp size={16} />
                </ActionIcon>
              </Tooltip>
            )}
          </Group>
        )
      }
      comboboxProps={{ withinPortal: true }}
    />
  )
}
