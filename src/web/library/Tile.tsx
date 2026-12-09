import { ActionIcon, Menu } from '@mantine/core'
import {
  IconDots,
  IconDownload,
  IconExternalLink,
  IconMusic,
  IconPencil,
  IconPhotoOff,
  IconPlayerPlay,
  IconTrash,
} from '@tabler/icons-react'
import { useState } from 'react'
import type { LibraryFile } from '../../shared/api.ts'
import { useApi } from '../data/context.tsx'
import { formatBytes, formatDate, formatDuration, isHttpUrl } from '../lib/format.ts'
import classes from './Tile.module.css'

export type TileAction = 'play' | 'rename' | 'delete'

/** Source URLs can come from tags in files added outside the app, so only http(s) links render. */
export function hasSourceLink(file: LibraryFile): boolean {
  return file.sourceUrl !== null && isHttpUrl(file.sourceUrl)
}

export function fileMeta(file: LibraryFile): string {
  const ext = file.name.slice(file.name.lastIndexOf('.') + 1).toUpperCase()
  return [ext, formatBytes(file.size), formatDate(file.createdAt)].join(' · ')
}

export function Tile({
  file,
  onAction,
}: {
  file: LibraryFile
  onAction: (action: TileAction, file: LibraryFile) => void
}) {
  const api = useApi()
  const [thumbnailFailed, setThumbnailFailed] = useState(false)
  const PlaceholderIcon = file.kind === 'audio' ? IconMusic : IconPhotoOff

  return (
    <article className={classes.tile} aria-label={file.name}>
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
            onError={() => setThumbnailFailed(true)}
          />
        )}
        <div className={classes.scrim} />
        <button
          type="button"
          className={classes.play}
          aria-label={`Play ${file.baseName}`}
          onClick={() => onAction('play', file)}
          style={{ background: 'none', border: 0, padding: 0 }}
        />
        <div className={classes.title}>{file.baseName}</div>
        <div className={classes.details}>
          <span className={classes.meta}>{fileMeta(file)}</span>
          {file.durationSec !== null && (
            <span className={classes.duration}>{formatDuration(file.durationSec)}</span>
          )}
        </div>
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
                leftSection={<IconPlayerPlay size={16} />}
                onClick={() => onAction('play', file)}
              >
                Play
              </Menu.Item>
              <Menu.Item
                component="a"
                href={api.fileUrl(file.name, { download: true })}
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
                onClick={() => onAction('rename', file)}
              >
                Rename…
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item
                color="red.9"
                leftSection={<IconTrash size={16} />}
                onClick={() => onAction('delete', file)}
              >
                Delete…
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </div>
      </div>
    </article>
  )
}
