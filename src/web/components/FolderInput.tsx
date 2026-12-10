import {
  ActionIcon,
  Autocomplete,
  Badge,
  type ComboboxItem,
  Group,
  type OptionsFilter,
  Text,
  Tooltip,
} from '@mantine/core'
import { IconArrowBackUp, IconFolder, IconFolderOff } from '@tabler/icons-react'
import type { ReactNode } from 'react'
import { useFolders } from '../data/queries.ts'
import { sortFolderNames } from '../lib/library.ts'

const sameName = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase()

/** Typing filters; a value that already names a folder lists them all, so the list stays browsable. */
const folderFilter: OptionsFilter = ({ options, search }) => {
  const items = options as ComboboxItem[]
  const query = search.trim()
  if (query === '' || items.some((item) => sameName(item.value, query))) return items
  return items.filter((item) => item.value.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
}

export interface FolderInputProps {
  value: string
  onChange: (value: string) => void
  label?: ReactNode
  /** Accessible name when there is no visible label. */
  ariaLabel?: string
  description?: ReactNode
  error?: ReactNode
  /** No folder is known yet: the server picks the uploader's (ADR 0015). */
  pending?: boolean
  edited?: boolean
  onReset?: () => void
  resetLabel?: string
  autoFocus?: boolean
}

/**
 * A folder name with the existing folders as suggestions (ADR 0015). An empty value means no
 * folder; a name that matches no folder is marked as new, since saving there creates it.
 */
export function FolderInput(props: FolderInputProps) {
  const names = sortFolderNames((useFolders().data?.folders ?? []).map((folder) => folder.name))
  const trimmed = props.value.trim()
  const isNew = trimmed !== '' && !props.pending && !names.some((name) => sameName(name, trimmed))
  const showReset = Boolean(props.edited && props.onReset)
  const empty = trimmed === '' && !props.pending

  return (
    <Autocomplete
      label={
        props.label && (
          <>
            {props.label}
            {props.edited && (
              <Text span c="blue.9" fz="xs" fw={400}>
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
      leftSection={empty ? <IconFolderOff size={16} /> : <IconFolder size={16} />}
      data={names}
      filter={folderFilter}
      value={props.value}
      onChange={props.onChange}
      autoFocus={props.autoFocus}
      rightSectionWidth={(isNew ? 96 : 0) + (showReset ? 36 : 0) || undefined}
      rightSectionPointerEvents="all"
      rightSection={
        (isNew || showReset) && (
          <Group gap={4} wrap="nowrap" justify="flex-end" pr={4} w="100%">
            {isNew && (
              <Badge
                size="sm"
                variant="light"
                color="teal"
                c="teal.9"
                tt="none"
                style={{ flex: 'none' }}
              >
                New folder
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
