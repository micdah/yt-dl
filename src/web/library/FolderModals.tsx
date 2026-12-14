import {
  Alert,
  Box,
  Button,
  Divider,
  Group,
  Loader,
  Modal,
  Paper,
  Progress,
  Stack,
  Text,
  TextInput,
} from '@mantine/core'
import { IconAlertTriangle, IconFolder } from '@tabler/icons-react'
import {
  type ChangeEvent,
  type FormEvent,
  type JSX,
  type ReactNode,
  useEffect,
  useState,
} from 'react'
import { folderLabel, linkedFolderName, splitPlaylistSuffix } from '../../shared/names.ts'
import type { LibraryFolder, PlaylistProbe, ProbeResponse } from '../../shared/schemas/index.ts'
import { isHttpUrl, playlistUrlOf } from '../../shared/url.ts'
import { IconFolderPlaylist } from '../components/IconFolderPlaylist.tsx'
import { useApi } from '../data/context.tsx'
import { useCreateFolder, useDeleteFolder, useFolders, useRenameFolder } from '../data/queries.ts'
import { type PlaylistPlacement, playlistPlacement } from '../lib/library.ts'

const PROBE_DEBOUNCE_MS = 400

const NAME_HINT = 'Characters like : ? * are replaced with look-alikes.'

export function NewFolderModal(props: {
  onClose: () => void
  onCreated: (name: string) => void
}): JSX.Element {
  const [name, setName] = useState('')
  const create = useCreateFolder()

  function submit(event: FormEvent): void {
    event.preventDefault()
    create.mutate(name, {
      onSuccess: (folder: LibraryFolder): void => {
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
            onChange={(event: ChangeEvent<HTMLInputElement>): void =>
              setName(event.currentTarget.value)
            }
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
}): JSX.Element {
  const { label, playlistId } = splitPlaylistSuffix(props.folder)
  const [name, setName] = useState(label)
  const rename = useRenameFolder()

  function submit(event: FormEvent): void {
    event.preventDefault()
    // Only the label is edited; a playlist link stays (ADR 0013).
    const renamed = playlistId ? linkedFolderName(name.trim(), playlistId) : name
    rename.mutate(
      { folder: props.folder, name: renamed },
      {
        onSuccess: (renamed: LibraryFolder): void => {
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
                <IconFolderPlaylist size={16} color="var(--app-color-accent-icon)" />
              ) : (
                <IconFolder size={16} />
              )
            }
            value={name}
            onChange={(event: ChangeEvent<HTMLInputElement>): void =>
              setName(event.currentTarget.value)
            }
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
}): JSX.Element {
  const remove = useDeleteFolder()
  return (
    <Modal opened onClose={props.onClose} title="Delete folder?" centered>
      <Stack gap="md">
        <Text>
          “{folderLabel(props.folder)}” is empty and will be removed from the download folder.
        </Text>
        {remove.error && (
          <Text c="var(--app-color-error)" fz="sm">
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
            onClick={(): void =>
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
  | { status: 'ready'; playlist: PlaylistProbe; placement: PlaylistPlacement }

/** Why a probed link can't be linked to a folder, or null when it can (ADR 0013). */
function linkProblem(
  probe: ProbeResponse,
  folders: readonly string[],
  folder: string,
): string | null {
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

/** Links a folder to a YouTube playlist by adding the playlist id to its name (ADR 0013). */
export function LinkFolderModal(props: {
  folder: string
  /** Files in the folder as the folder column counts them; undefined until the library loads. */
  folderFiles: number | undefined
  onClose: () => void
  onLinked: (name: string, playlistTitle: string | null) => void
}): JSX.Element {
  const api = useApi()
  const [url, setUrl] = useState('')
  const [probe, setProbe] = useState<LinkProbe>({ status: 'idle' })
  const folders = (useFolders().data?.folders ?? []).map((folder) => folder.name)
  const rename = useRenameFolder()
  const label = folderLabel(props.folder)
  // A video opened from a playlist links that playlist, as in the download form (ADR 0007).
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
          const placement = playlistPlacement(result.entries, props.folder)
          setProbe({ status: 'ready', playlist: result, placement })
        },
        (error: Error) => {
          if (!controller.signal.aborted) setProbe({ status: 'error', message: error.message })
        },
      )
    }, PROBE_DEBOUNCE_MS)
    return (): void => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [trimmed])

  function submit(event: FormEvent): void {
    event.preventDefault()
    if (probe.status !== 'ready') return
    const { playlist } = probe
    rename.mutate(
      { folder: props.folder, name: linkedFolderName(label, playlist.playlistId) },
      {
        onSuccess: (renamed: LibraryFolder): void => {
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
            description="Check for new videos then lists the playlist’s videos that aren’t in the library, to download into this folder."
            placeholder="https://www.youtube.com/playlist?list=…"
            type="url"
            inputMode="url"
            autoComplete="off"
            value={url}
            onChange={(event: ChangeEvent<HTMLInputElement>): void =>
              setUrl(event.currentTarget.value)
            }
            error={probe.status === 'error' ? probe.message : rename.error?.message}
            data-autofocus
          />
          {probe.status === 'loading' && (
            <Group gap="xs" c="var(--app-color-muted)">
              <Loader size="xs" />
              <Text fz="sm">Loading the playlist…</Text>
            </Group>
          )}
          {probe.status === 'ready' && (
            <PlacementSummary
              playlist={probe.playlist}
              placement={probe.placement}
              label={label}
              folderFiles={props.folderFiles}
            />
          )}
          {probe.status === 'ready' && probe.placement.suspect && (
            <Alert
              color="orange"
              icon={<IconAlertTriangle size={20} />}
              title="This may be the wrong folder"
            >
              {wrongFolderHint(probe.placement, label)}
            </Alert>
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

const quoted = (folder: string | null): string =>
  folder === null ? 'No folder' : `“${folderLabel(folder)}”`

export function wrongFolderHint(placement: PlaylistPlacement, label: string): string | null {
  if (!placement.suspect) return null
  const other = quoted(placement.suspect.folder)
  const here = placement.here === 0 ? 'none' : placement.here
  const advice = splitPlaylistSuffix(placement.suspect.folder).playlistId
    ? `${other} is linked to another playlist, so make sure this is the folder you want.`
    : `To link ${other} instead, cancel and choose Link to playlist… on that folder.`
  return `${other} has ${placement.suspect.count} of this playlist’s videos and “${label}” has ${here}. ${advice}`
}

/** The other folders holding the playlist's videos; past three, the top two and a count. */
export function otherFolders(elsewhere: PlaylistPlacement['elsewhere']): string {
  const shown = elsewhere.length > 3 ? elsewhere.slice(0, 2) : elsewhere
  const rest = elsewhere.length - shown.length
  return [
    ...shown.map(({ folder, count }) => `${quoted(folder)} ${count}`),
    ...(rest ? [`and ${rest} more`] : []),
  ].join(' · ')
}

export function folderLine(label: string, files: number, here: number): string {
  const name = `“${label}”`
  if (files === 0) return `${name} is empty.`
  const count = files === 1 ? '1 file' : `${files} files`
  if (here === 0) return `${name} has ${count}, none from this playlist.`
  if (here === files) {
    return files === 1
      ? `${name} has 1 file, and it’s from this playlist.`
      : `${name} has ${count}, all ${files} from this playlist.`
  }
  return `${name} has ${count}, ${here} from this playlist.`
}

export function checkHint(placement: PlaylistPlacement, elsewhere: number): string {
  const parts = ['The folder keeps its name.']
  if (placement.missing > 0) {
    parts.push(
      `Check for new videos then lists the ${placement.missing} to download into this folder.`,
    )
  } else if (placement.here > 0 && elsewhere === 0) {
    parts.push('It already has every available video, so a check has nothing to download yet.')
  } else if (elsewhere > 0) {
    parts.push(
      'Every available video is already in the library, so a check has nothing to download yet.',
    )
  } else {
    parts.push('The playlist has no videos to download yet.')
  }
  if (elsewhere === 1) parts.push('The 1 in another folder is skipped and stays where it is.')
  if (elsewhere > 1)
    parts.push(`The ${elsewhere} in other folders are skipped and stay where they are.`)
  return parts.join(' ')
}

const PLACEMENT_COLORS = {
  here: 'blue.6',
  elsewhere: 'orange.5',
  missing: 'gray.5',
  unavailable: 'var(--app-color-chart-unavailable)',
} as const

function PlacementRow(props: {
  color: string
  label: string
  count: number
  children?: ReactNode
}): JSX.Element {
  const dimmed = props.count === 0
  return (
    <>
      <Box w={8} h={8} bg={props.color} style={{ borderRadius: '50%', alignSelf: 'center' }} />
      <Text fz="sm" c={dimmed ? 'dimmed' : undefined}>
        {props.label}
      </Text>
      <Text
        fz="sm"
        fw={dimmed ? 400 : 600}
        c={dimmed ? 'dimmed' : undefined}
        ta="right"
        style={{ fontVariantNumeric: 'tabular-nums' }}
      >
        {props.count}
      </Text>
      {props.children && (
        <Text
          fz="xs"
          c="var(--app-color-muted)"
          mb={4}
          style={{ gridColumn: '2 / 4', overflowWrap: 'anywhere' }}
        >
          {props.children}
        </Text>
      )}
    </>
  )
}

/** Where the playlist's videos already are, so a wrong folder stands out (ADR 0013). */
function PlacementSummary(props: {
  playlist: PlaylistProbe
  placement: PlaylistPlacement
  label: string
  /** Undefined until the library has loaded. */
  folderFiles: number | undefined
}): JSX.Element {
  const { playlist, placement } = props
  const elsewhere = placement.elsewhere.reduce((sum, other) => sum + other.count, 0)
  const total = playlist.entries.length
  const sections = [
    ['here', placement.here],
    ['elsewhere', elsewhere],
    ['missing', placement.missing],
    ['unavailable', placement.unavailable],
  ] as const
  return (
    <Paper bg="var(--app-color-inset)" p="sm" radius="sm">
      <Group gap="sm" wrap="nowrap">
        <IconFolderPlaylist
          size={20}
          color="var(--app-color-accent-icon)"
          style={{ flex: 'none' }}
        />
        <div style={{ minWidth: 0 }}>
          <Text fw={600} truncate title={playlist.title ?? undefined}>
            {playlist.title ?? playlist.playlistId}
          </Text>
          <Text fz="sm" c="var(--app-color-muted)">
            {['Playlist', playlist.uploader, total === 1 ? '1 video' : `${total} videos`]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </div>
      </Group>
      {total > 0 && (
        <Progress.Root size={6} mt="sm" mb={8} aria-hidden>
          {sections.map(([key, count]) =>
            count > 0 ? (
              <Progress.Section
                key={key}
                value={(count / total) * 100}
                color={PLACEMENT_COLORS[key]}
              />
            ) : null,
          )}
        </Progress.Root>
      )}
      <Box
        style={{
          display: 'grid',
          gridTemplateColumns: '8px 1fr auto',
          columnGap: 8,
          rowGap: 2,
          alignItems: 'baseline',
        }}
      >
        <PlacementRow color={PLACEMENT_COLORS.here} label="In this folder" count={placement.here} />
        <PlacementRow color={PLACEMENT_COLORS.elsewhere} label="In other folders" count={elsewhere}>
          {elsewhere > 0 && otherFolders(placement.elsewhere)}
        </PlacementRow>
        <PlacementRow
          color={PLACEMENT_COLORS.missing}
          label="Not in the library"
          count={placement.missing}
        />
        {placement.unavailable > 0 && (
          <PlacementRow
            color={PLACEMENT_COLORS.unavailable}
            label="Unavailable"
            count={placement.unavailable}
          />
        )}
      </Box>
      <Divider my="sm" color="var(--app-color-border)" />
      {props.folderFiles !== undefined && (
        <Group gap={8} wrap="nowrap" align="flex-start">
          <IconFolder
            size={16}
            color="var(--app-color-muted)"
            style={{ flex: 'none', marginTop: 3 }}
          />
          <Text fz="sm" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            {folderLine(props.label, Math.max(props.folderFiles, placement.here), placement.here)}
          </Text>
        </Group>
      )}
      <Text fz="xs" c="var(--app-color-muted)" mt={6}>
        {checkHint(placement, elsewhere)}
      </Text>
    </Paper>
  )
}
