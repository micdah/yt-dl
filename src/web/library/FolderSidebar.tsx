import { ActionIcon, CloseButton, Menu, Text, Tooltip, UnstyledButton } from '@mantine/core'
import {
  IconDots,
  IconFolder,
  IconFolderOff,
  IconFolderPlus,
  IconFolders,
  IconLayoutSidebarLeftCollapse,
  IconPencil,
  IconTrash,
} from '@tabler/icons-react'
import type { ReactNode } from 'react'
import type { LibraryFolder } from '../../shared/api.ts'
import type { FolderView } from '../useRoute.ts'
import classes from './FolderSidebar.module.css'

export interface FolderSidebarProps {
  /** Sorted by name (ADR 0015). */
  folders: LibraryFolder[]
  /** Files per folder; the key null counts the files outside any folder. */
  counts: ReadonlyMap<string | null, number>
  total: number
  view: FolderView
  onSelect: (view: FolderView) => void
  onNew: () => void
  onRename: (folder: string) => void
  onDelete: (folder: string) => void
  /** Hides the column on wide screens; absent in the drawer. */
  onCollapse?: () => void
  /** Closes the drawer on narrow screens. */
  onClose?: () => void
}

/** The Library's folder column: All folders, No folder, then every folder with its count. */
export function FolderSidebar(props: FolderSidebarProps) {
  const { view, counts } = props
  return (
    <nav className={classes.panel} aria-label="Folders">
      <div className={classes.header}>
        <span className={classes.heading}>Folders</span>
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
        onClick={() => props.onSelect({ kind: 'all' })}
      />
      <Row
        icon={<IconFolderOff size={18} />}
        label="No folder"
        count={counts.get(null) ?? 0}
        active={view.kind === 'root'}
        onClick={() => props.onSelect({ kind: 'root' })}
      />
      <div className={classes.divider} />
      {props.folders.length === 0 && (
        <Text fz="sm" c="gray.7" px={10} py={4}>
          No folders yet.
        </Text>
      )}
      {props.folders.map((folder) => (
        <Row
          key={folder.name}
          icon={<IconFolder size={18} />}
          label={folder.name}
          count={counts.get(folder.name) ?? 0}
          active={view.kind === 'folder' && view.name === folder.name}
          onClick={() => props.onSelect({ kind: 'folder', name: folder.name })}
          menu={<FolderMenu folder={folder} count={counts.get(folder.name) ?? 0} {...props} />}
        />
      ))}
    </nav>
  )
}

function FolderMenu({
  folder,
  count,
  onRename,
  onDelete,
}: { folder: LibraryFolder; count: number } & FolderSidebarProps) {
  return (
    <Menu position="bottom-start" width={260} withinPortal>
      <Menu.Target>
        <ActionIcon
          variant="subtle"
          color="gray"
          size="sm"
          aria-label={`Actions for folder ${folder.name}`}
        >
          <IconDots size={16} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item leftSection={<IconPencil size={16} />} onClick={() => onRename(folder.name)}>
          Rename folder…
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item
          color="red.9"
          leftSection={<IconTrash size={16} />}
          disabled={!folder.empty}
          onClick={() => onDelete(folder.name)}
        >
          Delete folder…
        </Menu.Item>
        {/* Outside the disabled item, which keyboard navigation skips. */}
        {!folder.empty && (
          <Menu.Label fz="xs" fw={400} c="gray.7" pt={0} style={{ textTransform: 'none' }}>
            {count > 0
              ? 'Only empty folders can be deleted. Move or delete its files first.'
              : 'It holds files the library doesn’t show, like hidden or non-media files.'}
          </Menu.Label>
        )}
      </Menu.Dropdown>
    </Menu>
  )
}

function Row(props: {
  icon: ReactNode
  label: string
  count: number
  active: boolean
  onClick: () => void
  menu?: ReactNode
}) {
  return (
    <div className={classes.row} data-active={props.active || undefined}>
      <UnstyledButton
        className={classes.button}
        onClick={props.onClick}
        aria-current={props.active ? 'true' : undefined}
        title={props.label}
      >
        <span className={classes.icon}>{props.icon}</span>
        <span className={classes.name}>{props.label}</span>
        <span className={classes.count}>{props.count}</span>
      </UnstyledButton>
      <div className={classes.menu}>{props.menu}</div>
    </div>
  )
}
