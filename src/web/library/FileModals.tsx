import { Alert, Anchor, Button, Collapse, Group, Loader, Modal, Stack, Text } from '@mantine/core'
import {
  IconAlertCircle,
  IconChevronDown,
  IconChevronRight,
  IconDownload,
  IconExternalLink,
  IconFolderSymlink,
} from '@tabler/icons-react'
import { type FormEvent, type JSX, useId, useState } from 'react'
import { folderLabel } from '../../shared/names.ts'
import type { LibraryFile } from '../../shared/schemas/index.ts'
import { FolderInput } from '../components/FolderInput.tsx'
import { SuffixInput } from '../components/SuffixInput.tsx'
import { useApi } from '../data/context.tsx'
import {
  type BulkFailure,
  type BulkResult,
  useDeleteFiles,
  useFolders,
  useMoveFiles,
  useRenameFile,
} from '../data/queries.ts'
import { formatBytes } from '../lib/format.ts'
import {
  choiceFolder,
  filesToMove,
  resolveFolder,
  resolveFolderChoice,
  totalSize,
} from '../lib/library.ts'
import { FileDate } from './FileDate.tsx'
import classes from './FileModals.module.css'
import { MediaChips, MediaDetailsGrid } from './MediaDetails.tsx'
import { fileExtension, hasSourceLink } from './Tile.tsx'

interface ModalProps {
  file: LibraryFile
  onClose: () => void
}

export function PlayerModal({ file, onClose }: ModalProps): JSX.Element {
  const api = useApi()
  const src = api.fileUrl(file)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const detailsId = useId()
  const extension = fileExtension(file)
  const meta = (
    <Text fz="sm" c="var(--app-color-muted)">
      {[extension, formatBytes(file.size)].join(' · ')} · <FileDate file={file} />
    </Text>
  )

  return (
    <Modal
      opened
      onClose={onClose}
      title={
        <>
          {file.folder !== null && (
            <Text span c="var(--app-color-muted)">
              {folderLabel(file.folder)} /{' '}
            </Text>
          )}
          {file.baseName}
          <Text span c="var(--app-color-muted)">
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
              <Text fz="sm" c="var(--app-color-muted)" aria-hidden>
                ·
              </Text>
              <Anchor
                component="button"
                type="button"
                fz="sm"
                aria-expanded={detailsOpen}
                aria-controls={detailsId}
                onClick={(): void => setDetailsOpen((open) => !open)}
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

export function RenameModal({ file, onClose }: ModalProps): JSX.Element {
  const [baseName, setBaseName] = useState(file.baseName)
  const rename = useRenameFile()

  function submit(event: FormEvent): void {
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

interface BulkModalProps {
  files: readonly LibraryFile[]
  onClose: () => void
  /** Every file was handled; `folder` is where a move put them. */
  onSuccess: (count: number, folder: string | null) => void
  /** Some of several files failed; they stay selected. */
  onPartialFailure: (files: LibraryFile[]) => void
}

const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`

function listOf(parts: string[]): string {
  return parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`
}

/** Where the files come from: “Blender” (2) and no folder (1). */
function sourceSummary(files: readonly LibraryFile[]): string {
  if (files.length === 1) {
    const [file] = files as [LibraryFile]
    return `“${file.baseName}” is ${file.folder === null ? 'outside any folder' : `in “${folderLabel(file.folder)}”`}.`
  }
  const counts = new Map<string | null, number>()
  for (const file of files) counts.set(file.folder, (counts.get(file.folder) ?? 0) + 1)
  if (counts.size === 1) {
    const [folder] = counts.keys()
    return `All ${files.length} are ${folder == null ? 'outside any folder' : `in “${folderLabel(folder)}”`}.`
  }
  const parts = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(
      ([folder, count]) =>
        `${folder === null ? 'no folder' : `“${folderLabel(folder)}”`} (${count})`,
    )
  return `From ${listOf(parts)}.`
}

function FileList({
  files,
}: {
  files: readonly { file: LibraryFile; reason?: string }[]
}): JSX.Element {
  return (
    <ul className={classes.files}>
      {files.map(({ file, reason }) => (
        <li key={`${file.folder}\n${file.name}`}>
          <span className={classes.fileName}>
            {file.folder !== null && (
              <span className={classes.filePrefix}>{folderLabel(file.folder)} / </span>
            )}
            {file.name}
            {reason && <span className={classes.reason}>{reason}</span>}
          </span>
          <span className={classes.fileSize}>{formatBytes(file.size)}</span>
        </li>
      ))}
    </ul>
  )
}

/** What a bulk action couldn't do, listed with the server's reason per file. */
function FailureSummary({
  done,
  failed,
  outcome,
}: {
  done: number
  failed: readonly BulkFailure[]
  outcome: string
}): JSX.Element {
  const one = failed.length === 1
  return (
    <>
      <Alert color="red" variant="light" icon={<IconAlertCircle size={18} />}>
        {`${plural(done, 'file was', 'files were')} ${outcome}. ${
          one ? 'This one wasn’t, and it stays' : `These ${failed.length} weren’t, and they stay`
        } selected:`}
      </Alert>
      <FileList files={failed.map(({ file, message }) => ({ file, reason: message }))} />
    </>
  )
}

/** A button label that counts through a bulk action while it runs. */
function Progress({
  verb,
  finished,
  total,
}: {
  verb: string
  finished: number
  total: number
}): JSX.Element {
  return (
    <>
      <Loader size={14} color="var(--app-color-muted)" mr={8} />
      {`${verb} ${finished} of ${total}…`}
    </>
  )
}

export function DeleteModal({
  files,
  onClose,
  onSuccess,
  onPartialFailure,
}: BulkModalProps): JSX.Element {
  const remove = useDeleteFiles()
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState<{ done: number; failed: BulkFailure[] } | null>(null)
  const single = files.length === 1
  const busy = remove.isPending

  function submit(): void {
    setProgress(0)
    setResult(null)
    remove.mutate(
      { files, onProgress: setProgress },
      {
        onSuccess: (outcome: BulkResult): void => {
          if (outcome.failed.length === 0) {
            onSuccess(outcome.done, null)
            onClose()
            return
          }
          if (!single) onPartialFailure(outcome.failed.map(({ file }) => file))
          setResult(outcome)
        },
      },
    )
  }

  if (result && !single) {
    return (
      <Modal
        opened
        onClose={onClose}
        title={`Deleted ${result.done} of ${files.length} files`}
        centered
      >
        <Stack gap="md">
          <FailureSummary done={result.done} failed={result.failed} outcome="deleted" />
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>
              Close
            </Button>
          </Group>
        </Stack>
      </Modal>
    )
  }

  const [first] = files as [LibraryFile]
  return (
    <Modal
      opened
      onClose={busy ? (): void => {} : onClose}
      title={single ? 'Delete file?' : `Delete ${files.length} files?`}
      centered
    >
      <Stack gap="md">
        <Text>
          {single
            ? `“${first.name}” (${formatBytes(first.size)}) will be permanently deleted from the download folder. Other apps using the share, like Plex, will lose it too. This can't be undone.`
            : `These ${files.length} files (${formatBytes(totalSize(files))}) will be permanently deleted from the download folder. Other apps using the share, like Plex, will lose them too. This can't be undone.`}
        </Text>
        {!single && <FileList files={files.map((file) => ({ file }))} />}
        {single && result && (
          <Text c="var(--app-color-error)" fz="sm">
            {result.failed[0]?.message}
          </Text>
        )}
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            color="red.9"
            onClick={submit}
            loading={busy && single}
            disabled={busy && !single}
          >
            {busy && !single ? (
              <Progress verb="Deleting" finished={progress} total={files.length} />
            ) : single ? (
              'Delete'
            ) : (
              `Delete ${files.length} files`
            )}
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}

/** Moves files to another folder; a new name creates the folder, an empty one means no folder. */
export function MoveModal({
  files: initial,
  onClose,
  onSuccess,
  onPartialFailure,
}: BulkModalProps): JSX.Element {
  const [files, setFiles] = useState(initial)
  const shared = new Set(initial.map((file) => file.folder))
  const sharedFolder = shared.size === 1 ? (initial[0]?.folder ?? null) : null
  const [field, setField] = useState({
    value: sharedFolder === null ? '' : folderLabel(sharedFolder),
    picked: sharedFolder,
  })
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState<{
    done: number
    failed: BulkFailure[]
    folder: string | null
  } | null>(null)
  const folderNames = useFolders().data?.folders.map((each) => each.name) ?? []
  const move = useMoveFiles()
  const busy = move.isPending
  const single = files.length === 1
  const choice = resolveFolderChoice(field.value, field.picked, folderNames)
  const target = choiceFolder(choice)
  const resolved = resolveFolder(target, folderNames)
  const moving = filesToMove(files, target, folderNames)
  const staying = files.length - moving.length
  const isNew = choice.kind === 'new'
  const shown = resolved === null ? null : folderLabel(resolved)

  function submit(event: FormEvent): void {
    event.preventDefault()
    setProgress(0)
    setResult(null)
    move.mutate(
      { files: moving, folder: target, onProgress: setProgress },
      {
        onSuccess: (outcome: BulkResult): void => {
          if (outcome.failed.length === 0) {
            onSuccess(outcome.done, resolved)
            onClose()
            return
          }
          if (!single) onPartialFailure(outcome.failed.map(({ file }) => file))
          setResult({ ...outcome, folder: resolved })
        },
      },
    )
  }

  if (result && !single) {
    const failedFiles = result.failed.map(({ file }) => file)
    return (
      <Modal
        opened
        onClose={onClose}
        title={`Moved ${result.done} of ${result.done + result.failed.length} files`}
        centered
      >
        <Stack gap="md">
          <FailureSummary
            done={result.done}
            failed={result.failed}
            outcome={
              result.folder === null
                ? 'moved out of any folder'
                : `moved to “${folderLabel(result.folder)}”`
            }
          />
          <Group justify="flex-end" gap="xs">
            <Button variant="default" onClick={onClose}>
              Close
            </Button>
            <Button
              leftSection={<IconFolderSymlink size={16} />}
              onClick={(): void => {
                setFiles(failedFiles)
                setField({ value: '', picked: null })
                setResult(null)
              }}
            >
              Pick another folder
            </Button>
          </Group>
        </Stack>
      </Modal>
    )
  }

  const where =
    resolved === null
      ? 'out of any folder'
      : isNew
        ? `to the new folder “${shown}”`
        : `to “${shown}”`
  const consequence =
    moving.length === 0
      ? `${single ? 'The file is' : `All ${files.length} are`} already ${
          resolved === null ? 'outside any folder' : `in “${shown}”`
        }.`
      : `${plural(moving.length, 'file', 'files')} will move ${where}.${
          staying > 0
            ? ` ${staying} ${staying === 1 ? 'is' : 'are'} already there and stay put.`
            : ''
        }`

  return (
    <Modal
      opened
      onClose={busy ? (): void => {} : onClose}
      title={single ? 'Move to folder' : `Move ${files.length} files`}
      centered
    >
      <form onSubmit={submit}>
        <Stack gap="md">
          <Text fz="sm" c="var(--app-color-muted)">
            {sourceSummary(files)}
          </Text>
          <FolderInput
            label="Folder"
            description={`Pick a folder or type a new name. Leave it empty to move the ${single ? 'file' : 'files'} out of any folder.`}
            value={field.value}
            picked={field.picked}
            choice={choice}
            onChange={(value: string, picked: string | null): void => setField({ value, picked })}
            error={single ? result?.failed[0]?.message : undefined}
            autoFocus
            disabled={busy}
          />
          {!single && <div className={classes.consequence}>{consequence}</div>}
          <Group justify="flex-end" gap="xs">
            <Button variant="default" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button
              type="submit"
              loading={busy && single}
              disabled={moving.length === 0 || (busy && !single)}
            >
              {busy && !single ? (
                <Progress verb="Moving" finished={progress} total={moving.length} />
              ) : moving.length > 1 ? (
                `Move ${moving.length} files`
              ) : (
                'Move'
              )}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}
