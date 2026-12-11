import { Button, CloseButton, Tooltip } from '@mantine/core'
import { IconFilter, IconFolderSymlink, IconSquareCheck, IconTrash } from '@tabler/icons-react'
import type { JSX } from 'react'
import { formatBytes } from '../lib/format.ts'
import classes from './SelectionBar.module.css'

export interface SelectionBarProps {
  count: number
  size: number
  /** Files shown, which is what Select all selects. */
  shown: number
  /** The active filter, shown as a chip because the toolbar holding it is hidden. */
  query: string
  /** Two rows on narrow screens. */
  compact: boolean
  onClear: () => void
  onSelectAll: () => void
  onMove: () => void
  onDelete: () => void
}

/** Replaces the Library toolbar while files are selected. */
export function SelectionBar(props: SelectionBarProps): JSX.Element {
  const all = props.count === props.shown
  return (
    <div
      className={classes.bar}
      role="toolbar"
      aria-label="Selection"
      data-compact={props.compact || undefined}
    >
      <CloseButton
        size="lg"
        c="var(--app-color-accent)"
        aria-label="Clear selection"
        title="Clear selection (Esc)"
        onClick={props.onClear}
      />
      <span className={classes.count}>{props.count} selected</span>
      <span className={classes.size}>· {formatBytes(props.size)}</span>
      {props.query && !props.compact && (
        <Tooltip label="Select all only covers files that match the filter">
          <span className={classes.chip}>
            <IconFilter size={12} aria-hidden />
            <span>“{props.query}”</span>
          </span>
        </Tooltip>
      )}
      <span className={classes.spacer} />
      {all ? (
        <span className={classes.allNote}>
          {props.compact ? 'All shown' : `All ${props.shown} shown`}
        </span>
      ) : (
        <Button
          variant="subtle"
          leftSection={<IconSquareCheck size={16} />}
          onClick={props.onSelectAll}
        >
          {props.compact ? 'Select all' : `Select all ${props.shown}`}
        </Button>
      )}
      <div className={classes.actions}>
        <Button
          variant="default"
          leftSection={<IconFolderSymlink size={16} />}
          onClick={props.onMove}
        >
          Move to…
        </Button>
        <Button
          variant="outline"
          color="var(--app-color-error)"
          bg="var(--mantine-color-body)"
          leftSection={<IconTrash size={16} />}
          onClick={props.onDelete}
        >
          Delete…
        </Button>
      </div>
    </div>
  )
}
