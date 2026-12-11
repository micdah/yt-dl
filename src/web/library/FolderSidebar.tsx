import { ActionIcon, CloseButton, Menu, Text, Tooltip, UnstyledButton } from '@mantine/core'
import {
  IconDots,
  IconFolder,
  IconFolderOff,
  IconFolderPlus,
  IconFolders,
  IconLayoutSidebarLeftCollapse,
  IconLink,
  IconLinkOff,
  IconPencil,
  IconPlaylistAdd,
  IconTrash,
} from '@tabler/icons-react'
import { type DragEvent, type JSX, type ReactNode, useEffect, useState } from 'react'
import { splitPlaylistSuffix } from '../../shared/names.ts'
import type { LibraryFile, LibraryFolder } from '../../shared/schemas/index.ts'
import { IconFolderPlaylist } from '../components/IconFolderPlaylist.tsx'
import { sameName } from '../lib/library.ts'
import type { FolderView } from '../useRoute.ts'
import classes from './FolderSidebar.module.css'

export interface FolderSidebarProps {
  /** Sorted by name (docs/design/README.md). */
  folders: LibraryFolder[]
  /** Files per folder; the key null counts the files outside any folder. */
  counts: ReadonlyMap<string | null, number>
  total: number
  view: FolderView
  onSelect: (view: FolderView) => void
  onNew: () => void
  onRename: (folder: string) => void
  onDelete: (folder: string) => void
  /** Checks a playlist-linked folder for new videos (ADR 0013). */
  onCheck: (folder: string) => void
  onLink: (folder: string) => void
  onUnlink: (folder: string) => void
  /** Hides the column on wide screens; absent in the drawer. */
  onCollapse?: () => void
  /** Closes the drawer on narrow screens. */
  onClose?: () => void
  /** The files being dragged onto the column, if any. */
  dragging?: readonly LibraryFile[] | null
  /** Moves the dragged files into a folder, or out of any folder for null. */
  onDropFiles?: (folder: string | null) => void
}

/** The Library's folder column: All folders, No folder, then every folder with its count. */
export function FolderSidebar(props: FolderSidebarProps): JSX.Element {
  const { view, counts, dragging, onDropFiles } = props
  // A folder accepts a drop unless every dragged file is already in it.
  const dropOn = (folder: string | null): DropTarget | undefined =>
    dragging && onDropFiles
      ? {
          allowed: dragging.some((file) => file.folder !== folder),
          onDrop: (): void => onDropFiles(folder),
        }
      : undefined
  return (
    <nav className={classes.panel} aria-label="Folders">
      <div className={classes.header}>
        <span className={classes.heading} data-dragging={dragging ? true : undefined}>
          {dragging ? 'Drop on a folder' : 'Folders'}
        </span>
        <Tooltip label="New folder">
          <ActionIcon variant="subtle" color="gray" aria-label="New folder" onClick={props.onNew}>
            <IconFolderPlus size={18} />
          </ActionIcon>
        </Tooltip>
        {props.onCollapse && (
          <Tooltip label="Hide folders">
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label="Hide folders"
              onClick={props.onCollapse}
            >
              <IconLayoutSidebarLeftCollapse size={18} />
            </ActionIcon>
          </Tooltip>
        )}
        {props.onClose && <CloseButton aria-label="Close folders" onClick={props.onClose} />}
      </div>
      <Row
        icon={<IconFolders size={18} />}
        label="All folders"
        count={props.total}
        active={view.kind === 'all'}
        onClick={(): void => props.onSelect({ kind: 'all' })}
        drop={dragging ? { allowed: false, onDrop: (): void => {} } : undefined}
      />
      <Row
        icon={<IconFolderOff size={18} />}
        label="No folder"
        count={counts.get(null) ?? 0}
        active={view.kind === 'root'}
        onClick={(): void => props.onSelect({ kind: 'root' })}
        drop={dropOn(null)}
      />
      <div className={classes.divider} />
      {props.folders.length === 0 && (
        <Text fz="sm" c="var(--app-color-muted)" px={10} py={4}>
          No folders yet.
        </Text>
      )}
      {props.folders.map((folder) => (
        <Row
          key={folder.name}
          icon={
            splitPlaylistSuffix(folder.name).playlistId ? (
              <IconFolderPlaylist size={18} color="var(--app-color-accent-icon)" />
            ) : (
              <IconFolder size={18} />
            )
          }
          label={splitPlaylistSuffix(folder.name).label}
          hint={
            splitPlaylistSuffix(folder.name).playlistId ? 'Linked to a YouTube playlist' : undefined
          }
          count={counts.get(folder.name) ?? 0}
          active={view.kind === 'folder' && view.name === folder.name}
          onClick={(): void => props.onSelect({ kind: 'folder', name: folder.name })}
          drop={dropOn(folder.name)}
          menu={<FolderMenu folder={folder} count={counts.get(folder.name) ?? 0} {...props} />}
        />
      ))}
    </nav>
  )
}

function FolderMenu({
  folder,
  count,
  folders,
  onRename,
  onDelete,
  onCheck,
  onLink,
  onUnlink,
}: { folder: LibraryFolder; count: number } & FolderSidebarProps): JSX.Element {
  const { label, playlistId } = splitPlaylistSuffix(folder.name)
  // Unlinking renames the folder to its label, which another folder may already use.
  const labelTaken =
    playlistId !== null && folders.some((other) => other !== folder && sameName(other.name, label))
  return (
    <Menu position="bottom-start" width={260} withinPortal>
      <Menu.Target>
        <ActionIcon
          variant="subtle"
          color="gray"
          size="sm"
          aria-label={`Actions for folder ${label}${playlistId ? ' (linked to a playlist)' : ''}`}
        >
          <IconDots size={16} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        {playlistId && (
          <>
            <Menu.Item
              leftSection={<IconPlaylistAdd size={16} />}
              onClick={(): void => onCheck(folder.name)}
            >
              Check for new videos
            </Menu.Item>
            <Menu.Divider />
          </>
        )}
        <Menu.Item
          leftSection={<IconPencil size={16} />}
          onClick={(): void => onRename(folder.name)}
        >
          Rename folder…
        </Menu.Item>
        {playlistId ? (
          <>
            <Menu.Item
              leftSection={<IconLinkOff size={16} />}
              disabled={labelTaken}
              onClick={(): void => onUnlink(folder.name)}
            >
              Unlink from playlist
            </Menu.Item>
            {labelTaken && (
              <Menu.Label
                fz="xs"
                fw={400}
                c="var(--app-color-muted)"
                pt={0}
                style={{ textTransform: 'none' }}
              >
                Another folder is called “{label}”. Rename one of them first.
              </Menu.Label>
            )}
          </>
        ) : (
          <Menu.Item leftSection={<IconLink size={16} />} onClick={(): void => onLink(folder.name)}>
            Link to playlist…
          </Menu.Item>
        )}
        <Menu.Divider />
        <Menu.Item
          color="var(--app-color-error)"
          leftSection={<IconTrash size={16} />}
          disabled={!folder.empty}
          onClick={(): void => onDelete(folder.name)}
        >
          Delete folder…
        </Menu.Item>
        {/* Outside the disabled item, which keyboard navigation skips. */}
        {!folder.empty && (
          <Menu.Label
            fz="xs"
            fw={400}
            c="var(--app-color-muted)"
            pt={0}
            style={{ textTransform: 'none' }}
          >
            {count > 0
              ? 'Only empty folders can be deleted. Move or delete its files first.'
              : 'It holds files the library doesn’t show, like hidden or non-media files.'}
          </Menu.Label>
        )}
      </Menu.Dropdown>
    </Menu>
  )
}

interface DropTarget {
  allowed: boolean
  onDrop: () => void
}

function Row(props: {
  icon: ReactNode
  label: string
  count: number
  active: boolean
  onClick: () => void
  menu?: ReactNode
  /** Extra tooltip text, e.g. that the folder is linked to a playlist. */
  hint?: string
  /** Set while files are dragged over the column. */
  drop?: DropTarget
}): JSX.Element {
  const [over, setOver] = useState(false)
  const { drop } = props
  const dragging = drop !== undefined
  // A drag that ends elsewhere never sends dragleave.
  useEffect(() => {
    if (!dragging) setOver(false)
  }, [dragging])

  function dragOver(event: DragEvent): void {
    if (!drop?.allowed) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setOver(true)
  }

  function dragLeave(event: DragEvent): void {
    // Moving onto the button's own children also fires dragleave.
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false)
  }

  return (
    <div
      className={classes.row}
      data-active={props.active || undefined}
      data-drop={drop ? (drop.allowed ? 'allowed' : 'blocked') : undefined}
      data-over={(drop?.allowed && over) || undefined}
    >
      <UnstyledButton
        className={classes.button}
        onClick={props.onClick}
        aria-current={props.active ? 'true' : undefined}
        title={props.hint ? `${props.label} · ${props.hint}` : props.label}
        onDragOver={drop ? dragOver : undefined}
        onDragLeave={drop ? dragLeave : undefined}
        onDrop={
          drop?.allowed
            ? (event: DragEvent): void => {
                event.preventDefault()
                setOver(false)
                drop.onDrop()
              }
            : undefined
        }
      >
        <span className={classes.icon}>{props.icon}</span>
        <span className={classes.name}>{props.label}</span>
        {drop?.allowed && over ? (
          <span className={classes.dropLabel}>Move here</span>
        ) : (
          <span className={classes.count}>{props.count}</span>
        )}
      </UnstyledButton>
      <div className={classes.menu}>{props.menu}</div>
    </div>
  )
}
