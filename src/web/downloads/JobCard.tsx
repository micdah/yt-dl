import {
  ActionIcon,
  Anchor,
  Badge,
  Button,
  Group,
  Paper,
  Progress,
  Stack,
  Text,
} from '@mantine/core'
import { IconFolder, IconRefresh, IconX } from '@tabler/icons-react'
import type { JSX, ReactNode } from 'react'
import { CANCELLABLE_JOB_STATES } from '../../shared/constants.ts'
import {
  folderLabel,
  splitIdSuffix,
  splitPlaylistSuffix,
  splitProtectedSuffix,
} from '../../shared/names.ts'
import type { Job, JobState } from '../../shared/schemas/index.ts'
import { IconFolderPlaylist } from '../components/IconFolderPlaylist.tsx'
import { useJobAction } from '../data/queries.ts'
import { formatBytes, formatDuration, shortUrl } from '../lib/format.ts'
import { libraryHref } from '../useRoute.ts'

const STATE_BADGE: Record<JobState, { label: string; color: string }> = {
  queued: { label: 'Queued', color: 'gray' },
  probing: { label: 'Fetching info', color: 'gray' },
  downloading: { label: 'Downloading', color: 'blue' },
  processing: { label: 'Processing', color: 'violet' },
  cancelling: { label: 'Cancelling', color: 'gray' },
  done: { label: 'Done', color: 'green' },
  skipped: { label: 'Already in library', color: 'teal' },
  failed: { label: 'Failed', color: 'red' },
  interrupted: { label: 'Interrupted', color: 'orange' },
}

const BORDER: Partial<Record<JobState, string>> = {
  done: 'var(--app-color-job-done)',
  skipped: 'var(--app-color-job-skipped)',
  failed: 'var(--app-color-job-failed)',
  interrupted: 'var(--app-color-job-interrupted)',
}

const POSTPROCESSOR_LABEL: Record<string, string> = {
  Merger: 'Merging video and audio…',
  EmbedThumbnail: 'Embedding thumbnail…',
  Metadata: 'Writing metadata…',
  MoveFiles: 'Finishing…',
}

export function JobCard({ job }: { job: Job }): JSX.Element {
  const cancel = useJobAction('cancel')
  const retry = useJobAction('retry')
  const dismiss = useJobAction('dismiss')
  const badge = STATE_BADGE[job.state]
  const cancellable = CANCELLABLE_JOB_STATES.includes(job.state)
  const actionError = cancel.error ?? retry.error ?? dismiss.error

  return (
    <Paper
      component="article"
      withBorder
      radius="md"
      p="md"
      aria-label={displayTitle(job)}
      style={{
        borderColor: BORDER[job.state],
        opacity: job.state === 'cancelling' ? 0.75 : undefined,
      }}
    >
      <Group align="flex-start" wrap="nowrap" gap="md">
        <Stack gap={6} style={{ flex: 1, minWidth: 0 }}>
          <Group gap="xs" wrap="nowrap">
            <JobTitle job={job} />
            <Badge color={badge.color} variant="light" style={{ flex: 'none' }}>
              {badge.label}
            </Badge>
          </Group>
          {job.playlistTitle && (
            <Text fz="xs" c="var(--app-color-muted)" truncate mt={-4}>
              From playlist “{job.playlistTitle}”
            </Text>
          )}
          <JobBody job={job} />
          {actionError && (
            <Text fz="sm" c="var(--app-color-error)" role="alert">
              {actionError.message}
            </Text>
          )}
        </Stack>
        {cancellable && (
          <ActionIcon
            variant="default"
            size="lg"
            aria-label={job.state === 'queued' ? 'Remove from queue' : 'Cancel download'}
            onClick={(): void => cancel.mutate(job.id)}
            loading={cancel.isPending}
          >
            <IconX size={18} />
          </ActionIcon>
        )}
        {(job.state === 'failed' || job.state === 'interrupted') && (
          <Group gap="xs" wrap="nowrap" style={{ flex: 'none' }}>
            <Button
              variant="default"
              leftSection={<IconRefresh size={16} />}
              onClick={(): void => retry.mutate(job.id)}
              loading={retry.isPending}
            >
              Retry
            </Button>
            <Button
              variant="subtle"
              color="gray"
              onClick={(): void => dismiss.mutate(job.id)}
              loading={dismiss.isPending}
            >
              Dismiss
            </Button>
          </Group>
        )}
      </Group>
    </Paper>
  )
}

function displayTitle(job: Job): string {
  return job.fileName ?? job.name ?? shortUrl(job.url)
}

function queuedFolder(job: Job): string {
  if (job.folderFromUploader) return "Into the uploader's folder"
  return job.folder === null ? 'Outside any folder' : `Into “${folderLabel(job.folder)}”`
}

/** The Library, opened at the job's folder. */
function folderHref(job: Job): string {
  return libraryHref(job.folder === null ? { kind: 'root' } : { kind: 'folder', name: job.folder })
}

function JobTitle({ job }: { job: Job }): JSX.Element {
  const full = job.fileName ?? job.name
  if (!full) {
    return (
      <Text fw={600} c="var(--app-color-muted)" truncate style={{ flex: 1 }}>
        {shortUrl(job.url)}
      </Text>
    )
  }
  // `fileName` has an extension; `name` (before the download finishes) doesn't.
  const { baseName, suffix } = job.fileName
    ? splitProtectedSuffix(job.fileName)
    : { baseName: splitIdSuffix(full).base, suffix: splitIdSuffix(full).idSuffix }
  return (
    <Text fw={600} truncate style={{ flex: 1 }}>
      {job.folder !== null && (
        <Text span c="var(--app-color-muted)" fw={400}>
          {splitPlaylistSuffix(job.folder).playlistId ? (
            <IconFolderPlaylist
              size={16}
              style={{ verticalAlign: -2, marginRight: 4 }}
              aria-hidden
            />
          ) : (
            <IconFolder size={16} style={{ verticalAlign: -2, marginRight: 4 }} aria-hidden />
          )}
          {folderLabel(job.folder)} /{' '}
        </Text>
      )}
      {baseName}
      <Text span c="var(--app-color-muted)" fw={400}>
        {suffix}
      </Text>
    </Text>
  )
}

function Meta({ children }: { children: ReactNode }): JSX.Element {
  return (
    <Group gap="md" fz="sm" c="var(--app-color-muted)" style={{ rowGap: 2 }}>
      {children}
    </Group>
  )
}

function JobBody({ job }: { job: Job }): JSX.Element {
  const progress = job.progress
  switch (job.state) {
    case 'queued':
      return (
        <Text fz="sm" c="var(--app-color-muted)">
          {job.customName ? `Custom name “${job.customName}” · ` : ''}
          {queuedFolder(job)} · Starts when a slot frees up
        </Text>
      )
    case 'probing':
      return (
        <>
          <Progress value={100} striped animated color="gray.5" aria-hidden />
          <Text fz="sm" c="var(--app-color-muted)">
            Looking up title and formats…
          </Text>
        </>
      )
    case 'downloading': {
      const percent = progress?.percent ?? null
      return (
        <>
          <Progress
            value={percent ?? 100}
            striped={percent === null}
            animated={percent === null}
            color={percent === null ? 'blue.3' : undefined}
            aria-label="Download progress"
            aria-hidden={percent === null}
          />
          <Meta>
            {percent !== null && (
              <Text span fw={600} c="var(--app-color-strong)" fz="sm">
                {Math.floor(percent)}%
              </Text>
            )}
            {progress && (
              <span>
                {formatBytes(progress.downloadedBytes)}
                {progress.totalBytes ? ` of ${formatBytes(progress.totalBytes)}` : ' so far'}
              </span>
            )}
            {progress?.speedBps != null && <span>{formatBytes(progress.speedBps)}/s</span>}
            {progress?.etaSec != null && <span>{formatDuration(progress.etaSec)} left</span>}
            {progress?.part && (
              <span>
                Part {progress.part.index} of {progress.part.count}
              </span>
            )}
          </Meta>
        </>
      )
    }
    case 'processing':
      return (
        <>
          <Progress value={100} striped animated color="violet" aria-hidden />
          <Text fz="sm" c="var(--app-color-muted)">
            {POSTPROCESSOR_LABEL[progress?.postprocessor ?? ''] ?? 'Processing…'}
          </Text>
        </>
      )
    case 'cancelling':
      return (
        <Text fz="sm" c="var(--app-color-muted)">
          Stopping download and removing temporary files…
        </Text>
      )
    case 'done': {
      const renamed =
        job.fileName && job.name && !job.fileName.startsWith(`${job.name}.`)
          ? ' · name already existed, saved with a number'
          : ''
      return (
        <Text fz="sm" c="var(--app-color-muted)">
          Saved{renamed} · <Anchor href={folderHref(job)}>Show in Library</Anchor>
        </Text>
      )
    }
    case 'skipped':
      return (
        <Text fz="sm" c="var(--app-color-muted)">
          Not downloaded again: this video is already in your library ·{' '}
          <Anchor href={folderHref(job)}>Show in Library</Anchor>
        </Text>
      )
    case 'failed':
      return (
        <Text fz="sm" c="var(--app-color-error)">
          {job.error ?? 'The download failed.'}
        </Text>
      )
    case 'interrupted':
      return (
        <Text fz="sm" c="var(--app-color-muted)">
          The server restarted during this download. Retry starts it from scratch.
        </Text>
      )
  }
}
