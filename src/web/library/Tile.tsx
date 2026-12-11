import { ActionIcon, Menu } from '@mantine/core'
import {
  IconCheck,
  IconDots,
  IconDownload,
  IconExternalLink,
  IconFolder,
  IconFolderSymlink,
  IconMusic,
  IconPencil,
  IconPhotoOff,
  IconPlayerPlay,
  IconSquareCheck,
  IconTrash,
} from '@tabler/icons-react'
import {
  type DragEvent,
  type JSX,
  type MouseEvent,
  type PointerEvent,
  useRef,
  useState,
} from 'react'
import { folderLabel, splitPlaylistSuffix } from '../../shared/names.ts'
import type { LibraryFile } from '../../shared/schemas/index.ts'
import { IconFolderPlaylist } from '../components/IconFolderPlaylist.tsx'
import { useApi } from '../data/context.tsx'
import { formatBytes, formatDuration, isHttpUrl } from '../lib/format.ts'
import { codecLabel, resolutionLabel, summaryVideo } from '../lib/media.ts'
import { FileDate } from './FileDate.tsx'
import classes from './Tile.module.css'

export type TileAction = 'play' | 'rename' | 'move' | 'delete'

/** `toggle` flips one card; `range` applies that flip from the anchor through this card. */
export type SelectGesture = 'toggle' | 'range'

const LONG_PRESS_MS = 450
const LONG_PRESS_SLOP_PX = 8

/** Source URLs can come from tags in files added outside the app, so only http(s) links render. */
export function hasSourceLink(file: LibraryFile): boolean {
  return file.sourceUrl !== null && isHttpUrl(file.sourceUrl)
}

export function fileExtension(file: LibraryFile): string {
  return file.name.slice(file.name.lastIndexOf('.') + 1).toUpperCase()
}

/** Codecs lead, so a narrow tile's ellipsis cuts the date rather than them. */
function fileMeta(file: LibraryFile): string {
  const codecs = [summaryVideo(file)?.codec, file.media?.audio?.codec].filter(
    (codec) => codec !== undefined,
  )
  const lead = codecs.length > 0 ? codecs.map(codecLabel) : [fileExtension(file)]
  return [...lead, formatBytes(file.size)].join(' · ')
}

export interface TileProps {
  file: LibraryFile
  /** Shows the file's folder on its thumbnail (docs/design/README.md). */
  showFolder?: boolean
  /** Something is selected, so a click selects instead of playing. */
  selecting?: boolean
  selected?: boolean
  /** A held Shift would select (`add`) or unselect (`remove`) this card. */
  preview?: 'add' | 'remove'
  /** Faded while it is being dragged. */
  dragged?: boolean
  draggable?: boolean
  onAction: (action: TileAction, file: LibraryFile) => void
  onSelect: (file: LibraryFile, gesture: SelectGesture) => void
  onHover?: (file: LibraryFile | null) => void
  onDragStart?: (file: LibraryFile, event: DragEvent) => void
  onDragEnd?: () => void
}

export function Tile({
  file,
  showFolder = false,
  selecting = false,
  selected = false,
  preview,
  dragged = false,
  draggable = false,
  onAction,
  onSelect,
  onHover,
  onDragStart,
  onDragEnd,
}: TileProps): JSX.Element {
  const api = useApi()
  const [thumbnailFailed, setThumbnailFailed] = useState(false)
  const press = useRef<{ x: number; y: number; timer: number } | null>(null)
  const pressedLong = useRef(false)
  const lastPointer = useRef('')
  const checkbox = useRef<HTMLButtonElement>(null)
  const PlaceholderIcon = file.kind === 'audio' ? IconMusic : IconPhotoOff
  const video = summaryVideo(file)

  function cancelPress(): void {
    if (press.current) window.clearTimeout(press.current.timer)
    press.current = null
  }

  // Touch has no hover or modifier keys: a long-press starts selecting, then selects ranges.
  function pointerDown(event: PointerEvent): void {
    pressedLong.current = false
    lastPointer.current = event.pointerType
    if (event.pointerType !== 'touch') return
    if ((event.target as Element).closest(`.${classes.menu}, .${classes.check}`)) return
    cancelPress()
    const timer = window.setTimeout(() => {
      press.current = null
      pressedLong.current = true
      onSelect(file, selecting ? 'range' : 'toggle')
    }, LONG_PRESS_MS)
    press.current = { x: event.clientX, y: event.clientY, timer }
  }

  function pointerMove(event: PointerEvent): void {
    const start = press.current
    if (
      start &&
      Math.hypot(event.clientX - start.x, event.clientY - start.y) > LONG_PRESS_SLOP_PX
    ) {
      cancelPress()
    }
  }

  // On a device with touch and a trackpad, a finger's long-press selects, so only the trackpad drags.
  function dragStart(event: DragEvent): void {
    if (lastPointer.current === 'touch') {
      event.preventDefault()
      return
    }
    onDragStart?.(file, event)
  }

  function cardClick(event: MouseEvent): void {
    if (pressedLong.current) {
      pressedLong.current = false
      return
    }
    // While selecting, this button is hidden from assistive tech, so its checkbox keeps focus.
    // Moving focus on mousedown instead would cancel a drag.
    if (selecting) checkbox.current?.focus()
    if (event.metaKey || event.ctrlKey) onSelect(file, 'toggle')
    else if (selecting) onSelect(file, event.shiftKey ? 'range' : 'toggle')
    else onAction('play', file)
  }

  return (
    <article
      className={classes.tile}
      aria-label={file.name}
      data-selecting={selecting || undefined}
      data-selected={selected || undefined}
      data-preview={preview}
      data-dragged={dragged || undefined}
      draggable={draggable}
      onDragStart={draggable ? dragStart : undefined}
      onDragEnd={draggable ? onDragEnd : undefined}
      onMouseEnter={(): void => onHover?.(file)}
      onMouseLeave={(): void => onHover?.(null)}
      onPointerDown={pointerDown}
      onPointerMove={pointerMove}
      onPointerUp={cancelPress}
      onPointerCancel={cancelPress}
      onContextMenu={(event: MouseEvent<HTMLElement>): void => {
        if (pressedLong.current || press.current) event.preventDefault()
      }}
    >
      <div className={classes.frame}>
        {thumbnailFailed ? (
          <div className={classes.placeholder}>
            <PlaceholderIcon size={40} stroke={1.5} aria-hidden />
          </div>
        ) : (
          <img
            className={classes.image}
            src={file.thumbnailUrl}
            alt=""
            loading="lazy"
            draggable={false}
            onError={(): void => setThumbnailFailed(true)}
          />
        )}
        <div className={classes.scrim} />
        <div className={classes.topScrim} />
        {showFolder && file.folder !== null && (
          <span className={classes.folder}>
            {splitPlaylistSuffix(file.folder).playlistId ? (
              <IconFolderPlaylist size={13} aria-hidden />
            ) : (
              <IconFolder size={13} aria-hidden />
            )}
            <span>{folderLabel(file.folder)}</span>
          </span>
        )}
        <div className={classes.details}>
          <span className={classes.meta}>
            {fileMeta(file)} ·{' '}
            {/* Above the play button for its tooltip, so it passes the click on itself. */}
            <FileDate file={file} className={classes.date} onClick={cardClick} />
          </span>
          <span className={classes.badges}>
            {video && (
              <span className={classes.resolution}>
                {resolutionLabel(video.width, video.height)}
              </span>
            )}
            {file.durationSec !== null && (
              <span className={classes.duration}>{formatDuration(file.durationSec)}</span>
            )}
          </span>
        </div>
      </div>
      <div className={classes.title}>{file.baseName}</div>
      <button
        type="button"
        className={classes.play}
        aria-label={`Play ${file.baseName}`}
        title={file.baseName}
        onClick={cardClick}
        // While selecting, the checkbox is the accessible control for the same click.
        aria-hidden={selecting || undefined}
        tabIndex={selecting ? -1 : undefined}
      />
      <button
        ref={checkbox}
        type="button"
        className={classes.check}
        aria-label={`Select ${file.baseName}`}
        aria-pressed={selected}
        onClick={(event: MouseEvent<HTMLButtonElement>): void =>
          onSelect(file, selecting && event.shiftKey ? 'range' : 'toggle')
        }
      >
        <IconCheck size={16} stroke={3} aria-hidden />
      </button>
      <div className={classes.menu}>
        <Menu position="bottom-end" width={230} withinPortal>
          <Menu.Target>
            <ActionIcon
              variant="filled"
              color="dark"
              radius="xl"
              size="lg"
              aria-label={`Actions for ${file.baseName}`}
              style={{ background: 'rgb(0 0 0 / 0.6)' }}
            >
              <IconDots size={18} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item
              leftSection={<IconSquareCheck size={16} />}
              onClick={(): void => onSelect(file, 'toggle')}
            >
              Select
            </Menu.Item>
            <Menu.Divider />
            <Menu.Item
              leftSection={<IconPlayerPlay size={16} />}
              onClick={(): void => onAction('play', file)}
            >
              Play
            </Menu.Item>
            <Menu.Item
              component="a"
              href={api.fileUrl(file, { download: true })}
              download
              leftSection={<IconDownload size={16} />}
            >
              Download to this device
            </Menu.Item>
            {hasSourceLink(file) && (
              <Menu.Item
                component="a"
                href={file.sourceUrl ?? undefined}
                target="_blank"
                rel="noreferrer"
                leftSection={<IconExternalLink size={16} />}
              >
                Open source video
              </Menu.Item>
            )}
            <Menu.Item
              leftSection={<IconPencil size={16} />}
              onClick={(): void => onAction('rename', file)}
            >
              Rename…
            </Menu.Item>
            <Menu.Item
              leftSection={<IconFolderSymlink size={16} />}
              onClick={(): void => onAction('move', file)}
            >
              Move to folder…
            </Menu.Item>
            <Menu.Divider />
            <Menu.Item
              color="var(--app-color-error)"
              leftSection={<IconTrash size={16} />}
              onClick={(): void => onAction('delete', file)}
            >
              Delete…
            </Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </div>
    </article>
  )
}
