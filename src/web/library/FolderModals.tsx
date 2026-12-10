import { Button, Group, Loader, Modal, Paper, Stack, Text, TextInput } from '@mantine/core'
import { IconFolder } from '@tabler/icons-react'
import { type FormEvent, useEffect, useState } from 'react'
import type { PlaylistProbe, ProbeResponse } from '../../shared/api.ts'
import { folderLabel, linkedFolderName, splitPlaylistSuffix } from '../../shared/names.ts'
import { isHttpUrl, playlistUrlOf } from '../../shared/url.ts'
import { IconFolderPlaylist } from '../components/IconFolderPlaylist.tsx'
import { useApi } from '../data/context.tsx'
import { useCreateFolder, useDeleteFolder, useFolders, useRenameFolder } from '../data/queries.ts'

const PROBE_DEBOUNCE_MS = 400

const NAME_HINT = 'Characters like : ? * are replaced with look-alikes.'

export function NewFolderModal(props: { onClose: () => void; onCreated: (name: string) => void }) {
  const [name, setName] = useState('')
  const create = useCreateFolder()

  function submit(event: FormEvent) {
    event.preventDefault()
    create.mutate(name, {
      onSuccess: (folder) => {
        props.onCreated(folder.name)
        props.onClose()
      },
    })
  }

  return (
    <Modal opened onClose={props.onClose} title="New folder" centered>
      <form onSubmit={submit}>
        <Stack gap="md">
          <TextInput
            label="Folder name"
            description={NAME_HINT}
            leftSection={<IconFolder size={16} />}
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
            error={create.error?.message}
            data-autofocus
          />
          <Group justify="flex-end" gap="xs">
            <Button variant="default" onClick={props.onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={create.isPending} disabled={name.trim() === ''}>
              Create
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}

export function RenameFolderModal(props: {
  folder: string
  onClose: () => void
  onRenamed: (name: string) => void
}) {
  const { label, playlistId } = splitPlaylistSuffix(props.folder)
  const [name, setName] = useState(label)
  const rename = useRenameFolder()

  function submit(event: FormEvent) {
    event.preventDefault()
    // Only the label is edited; a playlist link stays (ADR 0016).
    const renamed = playlistId ? linkedFolderName(name.trim(), playlistId) : name
    rename.mutate(
      { folder: props.folder, name: renamed },
      {
        onSuccess: (renamed) => {
          props.onRenamed(renamed.name)
          props.onClose()
        },
      },
    )
  }

  return (
    <Modal opened onClose={props.onClose} title="Rename folder" centered>
      <form onSubmit={submit}>
        <Stack gap="md">
          <TextInput
            label="New name"
            description={`Files inside keep their names.${
              playlistId ? ' The folder stays linked to its playlist.' : ''
            } ${NAME_HINT}`}
            leftSection={
              playlistId ? (
                <IconFolderPlaylist size={16} color="var(--mantine-color-blue-8)" />
              ) : (
                <IconFolder size={16} />
              )
            }
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
            error={rename.error?.message}
            data-autofocus
          />
          <Group justify="flex-end" gap="xs">
            <Button variant="default" onClick={props.onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={rename.isPending} disabled={name.trim() === ''}>
              Rename
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}

export function DeleteFolderModal(props: {
  folder: string
  onClose: () => void
  onDeleted: () => void
}) {
  const remove = useDeleteFolder()
  return (
    <Modal opened onClose={props.onClose} title="Delete folder?" centered>
      <Stack gap="md">
        <Text>
          “{folderLabel(props.folder)}” is empty and will be removed from the download folder.
        </Text>
        {remove.error && (
          <Text c="red.9" fz="sm">
            {remove.error.message}
          </Text>
        )}
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={props.onClose}>
            Cancel
          </Button>
          <Button
            color="red.9"
            loading={remove.isPending}
            onClick={() =>
              remove.mutate(props.folder, {
                onSuccess: () => {
                  props.onDeleted()
                  props.onClose()
                },
              })
            }
          >
            Delete folder
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}

type LinkProbe =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; playlist: PlaylistProbe; missing: number }

/** Why a probed link can't be linked to a folder, or null when it can (ADR 0016). */
function linkProblem(probe: ProbeResponse, folders: readonly string[], folder: string) {
  if (probe.kind !== 'playlist')
    return 'This is a video, not a playlist. Paste the playlist’s link.'
  if (!probe.linkable) {
    return 'Only YouTube playlists can be linked. Open the playlist on YouTube and copy its link.'
  }
  const other = folders.find(
    (name) => name !== folder && splitPlaylistSuffix(name).playlistId === probe.playlistId,
  )
  return other ? `This playlist is already linked to “${folderLabel(other)}”.` : null
}

/** Links a folder to a YouTube playlist by adding the playlist id to its name (ADR 0016). */
export function LinkFolderModal(props: {
  folder: string
  onClose: () => void
  onLinked: (name: string, playlistTitle: string | null) => void
}) {
  const api = useApi()
  const [url, setUrl] = useState('')
  const [probe, setProbe] = useState<LinkProbe>({ status: 'idle' })
  const folders = (useFolders().data?.folders ?? []).map((folder) => folder.name)
  const rename = useRenameFolder()
  const label = folderLabel(props.folder)
  // A video opened from a playlist links that playlist, as in the download form (ADR 0008).
  const trimmed = playlistUrlOf(url.trim()) ?? url.trim()

  // biome-ignore lint/correctness/useExhaustiveDependencies: probes again only when the link changes
  useEffect(() => {
    if (trimmed === '') return setProbe({ status: 'idle' })
    if (!isHttpUrl(trimmed)) {
      return setProbe({ status: 'error', message: 'Enter a full link starting with https://' })
    }
    setProbe({ status: 'loading' })
    const controller = new AbortController()
    const timer = setTimeout(() => {
      api.probe(trimmed, controller.signal).then(
        (result) => {
          const problem = linkProblem(result, folders, props.folder)
          if (problem || result.kind !== 'playlist') {
            setProbe({ status: 'error', message: problem ?? '' })
            return
          }
          const missing = result.entries.filter(
            (entry) => !entry.existingFile && !entry.unavailable,
          ).length
          setProbe({ status: 'ready', playlist: result, missing })
        },
        (error: Error) => {
          if (!controller.signal.aborted) setProbe({ status: 'error', message: error.message })
        },
      )
    }, PROBE_DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [trimmed])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (probe.status !== 'ready') return
    const { playlist } = probe
    rename.mutate(
      { folder: props.folder, name: linkedFolderName(label, playlist.playlistId) },
      {
        onSuccess: (renamed) => {
          props.onLinked(renamed.name, playlist.title)
          props.onClose()
        },
      },
    )
  }

  return (
    <Modal opened onClose={props.onClose} title={`Link “${label}” to a playlist`} centered>
      <form onSubmit={submit}>
        <Stack gap="md">
          <TextInput
            label="YouTube playlist link"
            description="Check for new videos then downloads the playlist’s videos that aren’t in the library into this folder."
            placeholder="https://www.youtube.com/playlist?list=…"
            type="url"
            inputMode="url"
            autoComplete="off"
            value={url}
            onChange={(event) => setUrl(event.currentTarget.value)}
            error={probe.status === 'error' ? probe.message : rename.error?.message}
            data-autofocus
          />
          {probe.status === 'loading' && (
            <Group gap="xs" c="gray.7">
              <Loader size="xs" />
              <Text fz="sm">Loading the playlist…</Text>
            </Group>
          )}
          {probe.status === 'ready' && (
            <Paper bg="gray.0" p="sm" radius="sm">
              <Group gap="sm" wrap="nowrap">
                <IconFolderPlaylist size={20} color="var(--mantine-color-blue-8)" />
                <div style={{ minWidth: 0 }}>
                  <Text fw={600} truncate>
                    {probe.playlist.title ?? probe.playlist.playlistId}
                  </Text>
                  <Text fz="sm" c="gray.7">
                    {[
                      'Playlist',
                      probe.playlist.uploader,
                      `${probe.playlist.entries.length} videos`,
                      `${probe.missing} not in the library`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                </div>
              </Group>
              <Text fz="xs" c="gray.7" mt={6}>
                The folder keeps its name. Check it for new videos afterwards to download the{' '}
                {probe.missing}.
              </Text>
            </Paper>
          )}
          <Group justify="flex-end" gap="xs">
            <Button variant="default" onClick={props.onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={rename.isPending} disabled={probe.status !== 'ready'}>
              Link folder
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}
