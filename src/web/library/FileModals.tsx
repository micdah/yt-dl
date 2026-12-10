import { Anchor, Button, Collapse, Group, Modal, Stack, Text } from '@mantine/core'
import {
  IconChevronDown,
  IconChevronRight,
  IconDownload,
  IconExternalLink,
} from '@tabler/icons-react'
import { type FormEvent, useId, useState } from 'react'
import type { LibraryFile } from '../../shared/api.ts'
import { FolderInput } from '../components/FolderInput.tsx'
import { SuffixInput } from '../components/SuffixInput.tsx'
import { useApi } from '../data/context.tsx'
import { useDeleteFile, useMoveFile, useRenameFile } from '../data/queries.ts'
import { formatBytes, formatDate } from '../lib/format.ts'
import classes from './FileModals.module.css'
import { MediaChips, MediaDetailsGrid } from './MediaDetails.tsx'
import { fileExtension, hasSourceLink } from './Tile.tsx'

interface ModalProps {
  file: LibraryFile
  onClose: () => void
}

export function PlayerModal({ file, onClose }: ModalProps) {
  const api = useApi()
  const src = api.fileUrl(file)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const detailsId = useId()
  const extension = fileExtension(file)
  const meta = (
    <Text fz="sm" c="gray.7">
      {[extension, formatBytes(file.size), formatDate(file.createdAt)].join(' · ')}
    </Text>
  )

  return (
    <Modal
      opened
      onClose={onClose}
      title={
        <>
          {file.folder !== null && (
            <Text span c="gray.7">
              {file.folder} /{' '}
            </Text>
          )}
          {file.baseName}
          <Text span c="gray.7">
            {file.suffix}
          </Text>
        </>
      }
      size="xl"
      centered
    >
      <Stack gap="sm">
        {file.kind === 'video' ? (
          // biome-ignore lint/a11y/useMediaCaption: downloaded videos have no caption tracks
          <video
            src={src}
            controls
            preload="metadata"
            style={{ width: '100%', borderRadius: 4, background: '#000' }}
          />
        ) : (
          // biome-ignore lint/a11y/useMediaCaption: audio files have no caption tracks
          <audio src={src} controls preload="metadata" style={{ width: '100%' }} />
        )}
        <Group justify="space-between" gap="sm">
          {file.media ? <MediaChips file={file} media={file.media} /> : meta}
          <Group gap="xs" className={classes.actions}>
            {hasSourceLink(file) && (
              <Button
                component="a"
                href={file.sourceUrl ?? undefined}
                target="_blank"
                rel="noreferrer"
                variant="default"
                leftSection={<IconExternalLink size={16} />}
              >
                Source
              </Button>
            )}
            <Button
              component="a"
              href={api.fileUrl(file, { download: true })}
              download
              leftSection={<IconDownload size={16} />}
            >
              Download
            </Button>
          </Group>
        </Group>
        {file.media && (
          <>
            <Group gap={8}>
              {meta}
              <Text fz="sm" c="gray.7" aria-hidden>
                ·
              </Text>
              <Anchor
                component="button"
                type="button"
                fz="sm"
                aria-expanded={detailsOpen}
                aria-controls={detailsId}
                onClick={() => setDetailsOpen((open) => !open)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}
              >
                {detailsOpen ? 'Hide details' : 'Show all details'}
                {detailsOpen ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
              </Anchor>
            </Group>
            <Collapse expanded={detailsOpen} id={detailsId}>
              <MediaDetailsGrid file={file} media={file.media} extension={extension} />
            </Collapse>
          </>
        )}
      </Stack>
    </Modal>
  )
}

export function RenameModal({ file, onClose }: ModalProps) {
  const [baseName, setBaseName] = useState(file.baseName)
  const rename = useRenameFile()

  function submit(event: FormEvent) {
    event.preventDefault()
    rename.mutate({ file, baseName }, { onSuccess: onClose })
  }

  return (
    <Modal opened onClose={onClose} title="Rename file" size="lg" centered>
      <form onSubmit={submit}>
        <Stack gap="md">
          <SuffixInput
            id="rename"
            label="New name"
            value={baseName}
            onChange={setBaseName}
            suffix={file.suffix}
            error={rename.error?.message}
            description={`${
              file.suffix.startsWith(' [')
                ? 'The video ID and extension stay as they are.'
                : 'The extension stays as it is.'
            } Characters like : ? * are replaced with look-alikes.`}
            autoFocus
          />
          <Group justify="flex-end" gap="xs">
            <Button variant="default" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={rename.isPending} disabled={baseName.trim() === ''}>
              Rename
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}

export function DeleteModal({ file, onClose }: ModalProps) {
  const remove = useDeleteFile()
  return (
    <Modal opened onClose={onClose} title="Delete file?" centered>
      <Stack gap="md">
        <Text>
          “{file.name}” ({formatBytes(file.size)}) will be permanently deleted from the download
          folder. Other apps using the share, like Plex, will lose it too. This can't be undone.
        </Text>
        {remove.error && (
          <Text c="red.9" fz="sm">
            {remove.error.message}
          </Text>
        )}
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button
            color="red.9"
            loading={remove.isPending}
            onClick={() => remove.mutate(file, { onSuccess: onClose })}
          >
            Delete
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}

/** Moves a file to another folder; a new name creates the folder, an empty one means no folder. */
export function MoveModal({ file, onClose }: ModalProps) {
  const [folder, setFolder] = useState(file.folder ?? '')
  const move = useMoveFile()
  const target = folder.trim() === '' ? null : folder.trim()

  function submit(event: FormEvent) {
    event.preventDefault()
    move.mutate({ file, folder: target }, { onSuccess: onClose })
  }

  return (
    <Modal opened onClose={onClose} title="Move to folder" centered>
      <form onSubmit={submit}>
        <Stack gap="md">
          <Text fz="sm" c="gray.7">
            “{file.baseName}” is{' '}
            {file.folder === null ? 'outside any folder' : `in “${file.folder}”`}.
          </Text>
          <FolderInput
            label="Folder"
            description="Pick a folder or type a new name. Leave it empty to move the file out of any folder."
            value={folder}
            onChange={setFolder}
            error={move.error?.message}
            autoFocus
          />
          <Group justify="flex-end" gap="xs">
            <Button variant="default" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={move.isPending} disabled={target === file.folder}>
              Move
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}
