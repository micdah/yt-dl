import {
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Box,
  Button,
  Checkbox,
  Collapse,
  Group,
  Loader,
  Modal,
  Progress,
  Stack,
  Text,
} from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { notifications } from '@mantine/notifications'
import {
  IconAlertCircle,
  IconCheck,
  IconChevronDown,
  IconChevronUp,
  IconCircleCheck,
  IconClock,
  IconDownload,
  IconPlaylistAdd,
  IconRefresh,
} from '@tabler/icons-react'
import { type JSX, type ReactNode, useLayoutEffect, useState } from 'react'
import { MAX_BATCH_JOBS } from '../../shared/constants.ts'
import { folderLabel, splitPlaylistSuffix } from '../../shared/names.ts'
import type { CheckFolderResponse, PlaylistEntry } from '../../shared/schemas/index.ts'
import { EntryListBox, EntryRows } from '../components/EntryList.tsx'
import { IconFolderPlaylist } from '../components/IconFolderPlaylist.tsx'
import { PreviewSummary, playlistDetails } from '../components/PreviewSummary.tsx'
import { useCreateJobs, useFolders } from '../data/queries.ts'
import {
  type BatchFolder,
  batchErrorMessage,
  hasBadName,
  jobFor,
  NO_EDITS,
  type PickEdits,
  selectAllLabel,
} from '../lib/picks.ts'
import { routeHref } from '../useRoute.ts'
import {
  assignDefaults,
  type CheckTally,
  claimOf,
  countsLine,
  type FolderPicks,
  nothingNew,
  pickable,
  queuedMessage,
  statusLine,
  totalVideos,
} from './checkPicks.ts'
import { type FolderCheck, useFolderChecks } from './useFolderChecks.ts'

/** Rows follow the linked folder unless they pick their own. */
function batchFor(folder: string): BatchFolder {
  const { playlistId } = splitPlaylistSuffix(folder)
  return {
    folder,
    text: folderLabel(folder),
    choice: { kind: 'existing', name: folder, playlistId },
  }
}

const EMPTY: ReadonlySet<string> = new Set()

/**
 * Checks playlist-linked folders and lists their new videos to pick from, like the Downloads
 * picker, before anything is queued (ADR 0013). `folders` are on-disk names sorted by name.
 */
export function CheckPlaylistsModal(props: {
  folders: readonly string[]
  /** Every linked folder: a section per folder, even when there is one. */
  all: boolean
  onClose: () => void
}): JSX.Element {
  const { folders, onClose } = props
  const single = !props.all && folders.length === 1
  const wide = useMediaQuery('(min-width: 48em)', true)
  const folderNames = (useFolders().data?.folders ?? []).map((folder) => folder.name)
  const { checks, retry } = useFolderChecks(folders)
  const createJobs = useCreateJobs()
  const [picks, setPicks] = useState<FolderPicks>({})
  const [defaulted, setDefaulted] = useState<ReadonlySet<string>>(new Set())
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set())
  const [edits, setEdits] = useState<Readonly<Record<string, PickEdits>>>({})
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const [queued, setQueued] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const resultOf = (folder: string): CheckFolderResponse | null => {
    const check = checks.get(folder)
    return check?.status === 'done' ? check.result : null
  }

  // A finished check ticks its new videos once, before it is painted.
  useLayoutEffect(() => {
    const finished = folders.filter((folder) => resultOf(folder) && !defaulted.has(folder))
    if (finished.length === 0) return
    setPicks((current) =>
      finished.reduce(
        (next, folder) =>
          assignDefaults(next, folders, folder, resultOf(folder)?.entries ?? [], toggled),
        current,
      ),
    )
    setDefaulted((current) => new Set([...current, ...finished]))
  })

  const open = folders.filter((folder) => !queued.has(folder))
  const running = folders.filter((folder) => {
    const status = checks.get(folder)?.status
    return status === 'waiting' || status === 'checking'
  }).length
  const picked = (folder: string): ReadonlySet<string> => picks[folder] ?? EMPTY
  const count = open.reduce((sum, folder) => sum + picked(folder).size, 0)
  const tooMany = open.some((folder) => picked(folder).size > MAX_BATCH_JOBS)
  const badName = open.some((folder) => {
    const result = resultOf(folder)
    return (
      result !== null &&
      hasBadName(result.entries, picked(folder), edits[folder] ?? NO_EDITS, batchFor(folder))
    )
  })
  const nothingAtAll =
    running === 0 &&
    folders.every((folder) => checks.get(folder)?.status === 'done') &&
    folders.every((folder) => (resultOf(folder)?.entries.length ?? 0) === 0)
  const failedSingle = single && checks.get(folders[0] as string)?.status === 'failed'

  function toggle(folder: string, videoId: string, on: boolean): void {
    setToggled((current) => new Set(current).add(videoId))
    setPicks((current) => {
      const mine = new Set(current[folder])
      if (on) mine.add(videoId)
      else mine.delete(videoId)
      return { ...current, [folder]: mine }
    })
  }

  /** Ticks or unticks every pickable video of the given folders, earlier folders first. */
  function setAll(targets: readonly string[], on: boolean): void {
    setPicks((current) => {
      let next: FolderPicks = current
      for (const folder of targets) {
        const entries = resultOf(folder)?.entries ?? []
        next = { ...next, [folder]: on ? new Set(pickable(next, folder, entries)) : new Set() }
      }
      return next
    })
    const ids = targets.flatMap((folder) => (resultOf(folder)?.entries ?? []).map((e) => e.videoId))
    setToggled((current) => new Set([...current, ...ids]))
  }

  function allPicked(targets: readonly string[]): 'all' | 'some' | 'none' {
    const ids = targets.flatMap((folder) =>
      pickable(picks, folder, resultOf(folder)?.entries ?? []).map((id) => [folder, id] as const),
    )
    const on = ids.filter(([folder, id]) => picked(folder).has(id)).length
    if (ids.length > 0 && on === ids.length) return 'all'
    return on > 0 ? 'some' : 'none'
  }

  async function download(): Promise<void> {
    setBusy(true)
    setError(null)
    const done: { folder: string; count: number }[] = []
    for (const folder of open) {
      const result = resultOf(folder)
      const chosen = result?.entries.filter((entry) => picked(folder).has(entry.videoId)) ?? []
      if (!result || chosen.length === 0) continue
      const folderEdits = edits[folder] ?? NO_EDITS
      try {
        await createJobs.mutateAsync({
          playlistTitle: result.title ?? undefined,
          jobs: chosen.map((entry) => jobFor(folderEdits, entry, batchFor(folder), folderNames)),
        })
      } catch (cause) {
        const message = batchErrorMessage((cause as Error).message, chosen)
        setError(single ? message : `“${folderLabel(folder)}”: ${message}`)
        setBusy(false)
        if (done.length > 0) notifyQueued(done, 0)
        return
      }
      done.push({ folder, count: chosen.length })
      setQueued((current) => new Set(current).add(folder))
    }
    const waiting = done.reduce(
      (sum, { folder }) =>
        sum + Math.max(0, (resultOf(folder)?.entries.length ?? 0) - MAX_BATCH_JOBS),
      0,
    )
    notifyQueued(done, waiting)
    onClose()
  }

  const sectionProps = (folder: string): SectionProps => ({
    folder,
    check: checks.get(folder) ?? { status: 'waiting' },
    queued: queued.has(folder),
    picked: picked(folder),
    onToggle: (videoId: string, on: boolean): void => toggle(folder, videoId, on),
    onToggleAll: (on: boolean): void => setAll([folder], on),
    allPicked: allPicked([folder]),
    edits: edits[folder] ?? NO_EDITS,
    onEdits: (update: (current: PickEdits) => PickEdits): void =>
      setEdits((current) => ({ ...current, [folder]: update(current[folder] ?? NO_EDITS) })),
    folderNames,
    blockedBy: (entry: PlaylistEntry): string | null => {
      const owner = claimOf(picks, entry.videoId, folder)
      return owner === null ? null : `Also new in “${folderLabel(owner)}”: it downloads there`
    },
    collapsed: collapsed.has(folder),
    onCollapse: (): void =>
      setCollapsed((current) => {
        const next = new Set(current)
        if (!next.delete(folder)) next.add(folder)
        return next
      }),
    onRetry: (): void => retry(folder),
  })

  const title = single ? (
    <Group gap={8} wrap="nowrap">
      <IconFolderPlaylist size={20} color="var(--app-color-accent-icon)" aria-hidden />
      <Text fw={600} fz="lg" truncate>
        New videos for “{folderLabel(folders[0] as string)}”
      </Text>
    </Group>
  ) : (
    <Group gap={8} wrap="nowrap">
      <IconPlaylistAdd size={20} aria-hidden />
      <Text fw={600} fz="lg">
        New videos in linked folders
      </Text>
    </Group>
  )

  let hint: ReactNode = null
  if (error) hint = <Text c="var(--app-color-error)">{error}</Text>
  else if (!single && running > 0) {
    hint = 'You can untick and edit videos now. Download unlocks once every playlist is checked.'
  } else if (tooMany) {
    hint = (
      <Text span c="var(--app-color-error)">
        Pick at most {MAX_BATCH_JOBS} videos per playlist at a time.
      </Text>
    )
  } else if (!single) {
    const failed = folders.filter((folder) => checks.get(folder)?.status === 'failed')
    if (failed.length > 0) {
      hint = `${failed.map((folder) => `“${folderLabel(folder)}”`).join(', ')} couldn’t be checked and ${failed.length === 1 ? 'is' : 'are'} left out.`
    }
  }

  return (
    <Modal
      opened
      onClose={busy ? (): void => {} : onClose}
      title={title}
      size="xl"
      fullScreen={!wide}
      centered={wide}
    >
      <Stack gap="md">
        {single ? (
          <SingleBody {...sectionProps(folders[0] as string)} />
        ) : (
          <AllBody
            folders={folders}
            open={open}
            checks={checks}
            picks={picks}
            nothingAtAll={nothingAtAll}
            allPicked={allPicked(open)}
            onToggleAll={(on: boolean): void => setAll(open, on)}
            sectionProps={sectionProps}
          />
        )}
        <Group justify="space-between" align="center" wrap="wrap" gap="sm">
          <Box fz="sm" c="var(--app-color-muted)" miw={0} style={{ flex: '1 1 16rem' }}>
            {hint}
          </Box>
          {nothingAtAll || failedSingle ? (
            <Button variant="default" onClick={onClose}>
              Close
            </Button>
          ) : (
            <Group gap="sm" wrap="nowrap" style={{ flex: wide ? 'none' : '1 1 auto' }}>
              <Button variant="default" onClick={onClose} disabled={busy} style={{ flex: 1 }}>
                Cancel
              </Button>
              <Button
                leftSection={<IconDownload size={18} />}
                disabled={count === 0 || running > 0 || tooMany || badName}
                loading={busy}
                onClick={(): void => void download()}
                style={{ flex: wide ? 'none' : 2 }}
              >
                {count > 0 ? `Download ${count} ${count === 1 ? 'video' : 'videos'}` : 'Download'}
              </Button>
            </Group>
          )}
        </Group>
      </Stack>
    </Modal>
  )
}

function notifyQueued(done: readonly { folder: string; count: number }[], waiting: number): void {
  const count = done.reduce((sum, item) => sum + item.count, 0)
  notifications.show({
    color: 'blue',
    message: (
      <>
        {queuedMessage(
          count,
          done.map((item) => folderLabel(item.folder)),
          waiting,
        )}{' '}
        <Anchor href={routeHref('downloads')}>View downloads</Anchor>
      </>
    ),
  })
}

interface SectionProps {
  folder: string
  check: FolderCheck
  queued: boolean
  picked: ReadonlySet<string>
  onToggle: (videoId: string, on: boolean) => void
  onToggleAll: (on: boolean) => void
  allPicked: 'all' | 'some' | 'none'
  edits: PickEdits
  onEdits: (update: (current: PickEdits) => PickEdits) => void
  folderNames: readonly string[]
  blockedBy: (entry: PlaylistEntry) => string | null
  collapsed: boolean
  onCollapse: () => void
  onRetry: () => void
}

function RowsOf(props: SectionProps & { entries: readonly PlaylistEntry[] }): JSX.Element {
  return (
    <EntryRows
      entries={props.entries}
      selected={props.picked}
      onToggle={props.onToggle}
      edits={props.edits}
      onEdits={props.onEdits}
      batch={batchFor(props.folder)}
      folderNames={props.folderNames}
      blockedBy={props.blockedBy}
    />
  )
}

function SelectAll(props: {
  count: number
  state: 'all' | 'some' | 'none'
  onChange: (on: boolean) => void
  label?: string
}): JSX.Element {
  return (
    <Checkbox
      label={props.label ?? selectAllLabel(props.count)}
      checked={props.state === 'all'}
      indeterminate={props.state === 'some'}
      disabled={props.count === 0}
      onChange={(): void => props.onChange(props.state !== 'all')}
    />
  )
}

function NothingNew(props: { label: string; pending: number }): JSX.Element {
  const { title, text } = nothingNew(props.label, props.pending)
  const Icon = props.pending > 0 ? IconClock : IconCircleCheck
  return (
    <Stack align="center" gap={6} py="lg" ta="center" c="var(--app-color-muted)">
      <Icon size={36} color="var(--app-color-empty-icon)" aria-hidden />
      <Text fw={600} c="var(--app-color-strong)">
        {title}
      </Text>
      <Text fz="sm">{text}</Text>
    </Stack>
  )
}

/** One linked folder: its summary and its new videos. */
function SingleBody(props: SectionProps): JSX.Element {
  const { check, folder } = props
  const label = folderLabel(folder)
  if (check.status === 'waiting' || check.status === 'checking') {
    return <PreviewSummary loading loadingText="Checking the playlist…" />
  }
  if (check.status === 'failed') {
    return (
      <Alert
        color="red"
        icon={<IconAlertCircle size={20} />}
        title={`Couldn’t check “${label}” for new videos.`}
      >
        <Stack gap="sm" align="flex-start">
          <Text fz="sm">{check.message}</Text>
          <Button variant="default" leftSection={<IconRefresh size={16} />} onClick={props.onRetry}>
            Retry
          </Button>
        </Stack>
      </Alert>
    )
  }
  const { result } = check
  return (
    <>
      <PreviewSummary
        thumbnailUrl={result.entries.find((entry) => entry.thumbnailUrl)?.thumbnailUrl ?? null}
        title={result.title ?? label}
        details={playlistDetails(result.uploader, totalVideos(result))}
        note={countsLine(result)}
      />
      {result.entries.length === 0 ? (
        <NothingNew label={label} pending={result.pending} />
      ) : (
        <>
          <Text fz="sm" c="var(--app-color-muted)">
            New videos go into “{label}”. To change one video’s folder or file name, use its edit
            button.
          </Text>
          <SelectAll
            count={result.entries.length}
            state={props.allPicked}
            onChange={props.onToggleAll}
          />
          <EntryListBox mah={440} label="New videos">
            <RowsOf {...props} entries={result.entries} />
          </EntryListBox>
          <LaterLine entries={result.entries.length} />
        </>
      )}
    </>
  )
}

function LaterLine({ entries }: { entries: number }): JSX.Element | null {
  if (entries <= MAX_BATCH_JOBS) return null
  return (
    <Text fz="sm" c="var(--app-color-muted)">
      One check downloads at most {MAX_BATCH_JOBS} videos per playlist. Check again when these are
      done to get the other {entries - MAX_BATCH_JOBS}.
    </Text>
  )
}

/** Every linked folder: a status line, then a section per folder as its check finishes. */
function AllBody(props: {
  folders: readonly string[]
  /** The folders not queued yet. */
  open: readonly string[]
  checks: ReadonlyMap<string, FolderCheck>
  picks: FolderPicks
  nothingAtAll: boolean
  allPicked: 'all' | 'some' | 'none'
  onToggleAll: (on: boolean) => void
  sectionProps: (folder: string) => SectionProps
}): JSX.Element {
  const { folders, checks } = props
  const results = folders
    .map((folder) => checks.get(folder))
    .flatMap((check) => (check?.status === 'done' ? [check.result] : []))
  const newIds = new Set(results.flatMap((result) => result.entries.map((e) => e.videoId)))
  const tally: CheckTally = {
    folders: folders.length,
    finished: folders.filter((folder) => {
      const status = checks.get(folder)?.status
      return status === 'done' || status === 'failed'
    }).length,
    newVideos: newIds.size,
    withNew: results.filter((result) => result.entries.length > 0).length,
    upToDate: results.filter((result) => result.entries.length === 0).length,
    failed: folders.filter((folder) => checks.get(folder)?.status === 'failed').length,
  }
  const running = tally.finished < tally.folders
  const pickableIds = new Set(
    props.open.flatMap((folder) => {
      const check = checks.get(folder)
      return check?.status === 'done' ? check.result.entries.map((e) => e.videoId) : []
    }),
  )
  return (
    <>
      <Stack gap={6}>
        <Group gap="xs" c="var(--app-color-muted)" wrap="nowrap">
          {running && <Loader size={14} />}
          <Text fz="sm" role="status">
            {statusLine(tally)}
          </Text>
        </Group>
        {running && (
          <Progress
            value={(tally.finished / tally.folders) * 100}
            size="sm"
            aria-label="Playlists checked"
          />
        )}
      </Stack>
      {props.nothingAtAll ? (
        <Stack align="center" gap={6} py="lg" ta="center" c="var(--app-color-muted)">
          <IconCircleCheck size={36} color="var(--app-color-empty-icon)" aria-hidden />
          <Text fw={600} c="var(--app-color-strong)">
            Every linked folder is up to date
          </Text>
          <Text fz="sm">
            All the videos in their playlists are in the library or already downloading.
          </Text>
        </Stack>
      ) : (
        <>
          <SelectAll
            count={pickableIds.size}
            state={props.allPicked}
            onChange={props.onToggleAll}
            label={`Select all new (${pickableIds.size})`}
          />
          <EntryListBox mah={480} label="New videos by folder">
            {folders.map((folder, index) => (
              <Section key={folder} {...props.sectionProps(folder)} first={index === 0} />
            ))}
          </EntryListBox>
        </>
      )}
    </>
  )
}

function Section(props: SectionProps & { first: boolean }): JSX.Element {
  const { check, folder, queued } = props
  const label = folderLabel(folder)
  const result = check.status === 'done' ? check.result : null
  const hasNew = result !== null && result.entries.length > 0 && !queued
  let sub: ReactNode
  let badge: ReactNode = null
  if (queued) {
    sub = 'Queued.'
    badge = (
      <Badge
        size="sm"
        tt="none"
        color="teal"
        c="var(--app-color-teal)"
        variant="light"
        leftSection={<IconCheck size={12} />}
      >
        Queued
      </Badge>
    )
  } else if (check.status === 'waiting') {
    sub = 'Waiting for another check to finish.'
    badge = (
      <Badge size="sm" tt="none" color="gray" c="var(--app-color-muted)" variant="light">
        Waiting
      </Badge>
    )
  } else if (check.status === 'checking') {
    sub = 'Checking the playlist…'
    badge = (
      <Badge
        size="sm"
        tt="none"
        color="blue"
        c="var(--app-color-accent)"
        variant="light"
        leftSection={<Loader size={10} />}
      >
        Checking
      </Badge>
    )
  } else if (check.status === 'failed') {
    sub = 'Left out of this download.'
    badge = (
      <Badge size="sm" tt="none" color="red" c="var(--app-color-error)" variant="light">
        Couldn’t check
      </Badge>
    )
  } else if (result && result.entries.length === 0) {
    sub =
      result.pending > 0 ? nothingNew(label, result.pending).text : 'Every video is in the library.'
    badge = (
      <Badge size="sm" tt="none" color="gray" c="var(--app-color-muted)" variant="light">
        {result.pending > 0 ? 'Still downloading' : 'Up to date'}
      </Badge>
    )
  } else if (result) {
    sub = `Playlist “${result.title ?? label}” · ${countsLine(result)}`
    badge = (
      <Badge size="sm" tt="none" color="blue" c="var(--app-color-accent)" variant="light">
        {props.picked.size} of {result.entries.length} new
      </Badge>
    )
  }

  return (
    <Box
      component="li"
      style={{ borderTop: props.first ? undefined : '1px solid var(--app-color-border)' }}
    >
      <Group
        gap="sm"
        wrap="nowrap"
        align="flex-start"
        px="sm"
        py={8}
        bg="var(--app-color-inset)"
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 1,
          borderBottom:
            hasNew && !props.collapsed ? '1px solid var(--app-color-divider)' : undefined,
        }}
      >
        {hasNew ? (
          <Checkbox
            mt={2}
            aria-label={`Select all new in ${label}`}
            checked={props.allPicked === 'all'}
            indeterminate={props.allPicked === 'some'}
            onChange={(): void => props.onToggleAll(props.allPicked !== 'all')}
          />
        ) : (
          <Box w={20} style={{ flex: 'none' }} />
        )}
        <Box miw={0} style={{ flex: 1 }}>
          <Group gap={6} wrap="nowrap">
            <IconFolderPlaylist size={16} color="var(--app-color-accent-icon)" aria-hidden />
            <Text fw={600} truncate>
              {label}
            </Text>
          </Group>
          <Text fz="xs" c="var(--app-color-muted)">
            {sub}
          </Text>
        </Box>
        <Group gap={6} wrap="nowrap" style={{ flex: 'none' }}>
          {badge}
          {hasNew && (
            <ActionIcon
              variant="subtle"
              color="gray"
              size="sm"
              aria-label={`${props.collapsed ? 'Show' : 'Hide'} the videos for ${label}`}
              aria-expanded={!props.collapsed}
              onClick={props.onCollapse}
            >
              {props.collapsed ? <IconChevronDown size={16} /> : <IconChevronUp size={16} />}
            </ActionIcon>
          )}
        </Group>
      </Group>
      {check.status === 'failed' && !queued && (
        <Group gap="sm" px="sm" py={8} pl={44} wrap="wrap">
          <Text fz="xs" c="var(--app-color-error)" ff="monospace" miw={0} style={{ flex: 1 }}>
            {check.message}
          </Text>
          <Button
            size="compact-sm"
            variant="default"
            leftSection={<IconRefresh size={14} />}
            onClick={props.onRetry}
          >
            Retry
          </Button>
        </Group>
      )}
      {hasNew && result && (
        <Collapse expanded={!props.collapsed}>
          <Box component="ul" m={0} p={0} style={{ listStyle: 'none' }}>
            <RowsOf {...props} entries={result.entries} />
          </Box>
          <Box px="sm" pb={result.entries.length > MAX_BATCH_JOBS ? 8 : 0}>
            <LaterLine entries={result.entries.length} />
          </Box>
        </Collapse>
      )}
    </Box>
  )
}
