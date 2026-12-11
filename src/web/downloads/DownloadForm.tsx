import {
  ActionIcon,
  Box,
  Button,
  Group,
  Image,
  Paper,
  Skeleton,
  Stack,
  Text,
  TextInput,
  Title,
  Tooltip,
} from '@mantine/core'
import {
  IconArrowBackUp,
  IconDownload,
  IconListDetails,
  IconPlayerPlayFilled,
} from '@tabler/icons-react'
import { type ChangeEvent, type FormEvent, type JSX, useState } from 'react'
import type { PlaylistProbe, VideoProbe } from '../../shared/schemas/index.ts'
import { playlistUrlOf } from '../../shared/url.ts'
import { SuffixInput } from '../components/SuffixInput.tsx'
import { useCreateJob } from '../data/queries.ts'
import { formatDuration, isHttpUrl } from '../lib/format.ts'
import { displayPath, isOnlyDots } from '../lib/library.ts'
import { FolderField } from './FolderField.tsx'
import { PlaylistPicker, playlistCounts } from './PlaylistPicker.tsx'
import { useFolderSuggestion } from './useFolderSuggestion.ts'
import { useNameSuggestion } from './useNameSuggestion.ts'

export function DownloadForm(): JSX.Element {
  const [url, setUrl] = useState('')
  const trimmedUrl = url.trim()
  const suggestion = useNameSuggestion(trimmedUrl)
  const createJob = useCreateJob()
  const urlIsValid = isHttpUrl(trimmedUrl)
  const urlError =
    trimmedUrl !== '' && !urlIsValid ? 'Enter a full link starting with https://' : undefined
  const { preview } = suggestion
  const ready = preview.status === 'ready' ? preview.preview : null
  const playlist = ready?.kind === 'playlist' ? ready : null
  const video = ready?.kind === 'video' ? ready : null
  const playlistUrl = playlistUrlOf(trimmedUrl)
  const folder = useFolderSuggestion(trimmedUrl, preview)

  // Keep a URL the user started typing while the request was in flight.
  const clearUrl = (submitted: string): void =>
    setUrl((current) => (current.trim() === submitted ? '' : current))

  function submit(event: FormEvent): void {
    event.preventDefault()
    // A playlist is submitted by its picker; Enter in the URL field does nothing then.
    if (!urlIsValid || playlist || video?.existingFile || isOnlyDots(folder.value)) return
    const submitted = trimmedUrl
    createJob.mutate(
      { url: submitted, customName: suggestion.customName, folder: folder.request },
      { onSuccess: () => clearUrl(submitted) },
    )
  }

  return (
    <Paper component="form" onSubmit={submit} withBorder shadow="xs" radius="md" p="lg">
      <Stack gap="md">
        <Title order={2} size="h4">
          New download
        </Title>
        <TextInput
          label="Video or playlist URL"
          type="url"
          inputMode="url"
          placeholder="https://www.youtube.com/watch?v=…"
          value={url}
          onChange={(event: ChangeEvent<HTMLInputElement>): void =>
            setUrl(event.currentTarget.value)
          }
          error={urlError}
          autoComplete="off"
        />
        {preview.status === 'error' && (
          <Text c="var(--app-color-error)" fz="sm" role="status">
            {preview.message.replace(/\.?$/, '.')}
            {preview.mayStillWork && ' You can still try to download it.'}
          </Text>
        )}
        {preview.status === 'loading' && <Summary loading />}
        {video && <VideoSummary video={video} />}
        {playlist && <PlaylistSummary playlist={playlist} />}
        {playlistUrl && !playlist && (
          <Group gap="xs" wrap="nowrap">
            <Text fz="sm" c="var(--app-color-muted)">
              This video is part of a playlist.
            </Text>
            <Button
              variant="subtle"
              size="compact-sm"
              leftSection={<IconListDetails size={16} />}
              onClick={(): void => setUrl(playlistUrl)}
            >
              Load the whole playlist instead
            </Button>
          </Group>
        )}
        {playlist ? (
          <>
            <FolderField state={folder} />
            <PlaylistPicker
              key={trimmedUrl}
              playlist={playlist}
              folder={folder.folder}
              folderText={folder.value}
              folderChoice={folder.choice}
              onQueued={(): void => clearUrl(trimmedUrl)}
            />
          </>
        ) : (
          <>
            <FolderField state={folder} />
            <SuffixInput
              id="file-name"
              label={
                <>
                  File name{' '}
                  {suggestion.edited && (
                    <Text span c="var(--app-color-accent)" fz="xs" fw={400}>
                      · edited
                    </Text>
                  )}
                </>
              }
              value={suggestion.name}
              onChange={suggestion.setName}
              suffix={video ? video.suffix : ' [video ID].mp4'}
              placeholder="Filled in from the video once the link is valid"
              description="Suggested from the video's uploader and title. The video ID and extension are always added."
              rightSection={
                suggestion.edited && (
                  <Tooltip label="Reset to suggested name">
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      aria-label="Reset to suggested name"
                      onClick={suggestion.reset}
                    >
                      <IconArrowBackUp size={16} />
                    </ActionIcon>
                  </Tooltip>
                )
              }
            />
            {createJob.error && (
              <Text c="var(--app-color-error)" fz="sm">
                {createJob.error.message}
              </Text>
            )}
            <Group justify="flex-end">
              <Button
                type="submit"
                size="md"
                leftSection={<IconDownload size={18} />}
                disabled={!urlIsValid || Boolean(video?.existingFile) || isOnlyDots(folder.value)}
                loading={createJob.isPending}
              >
                Download
              </Button>
            </Group>
          </>
        )}
      </Stack>
    </Paper>
  )
}

function VideoSummary({ video }: { video: VideoProbe }): JSX.Element {
  return (
    <Summary
      thumbnailUrl={video.thumbnailUrl}
      title={video.title ?? video.videoId}
      details={[
        video.uploader,
        video.durationSec != null ? formatDuration(video.durationSec) : null,
      ]}
      note={
        video.existingFile && `Already in your library as “${displayPath(video.existingFile)}”.`
      }
    />
  )
}

function PlaylistSummary({ playlist }: { playlist: PlaylistProbe }): JSX.Element {
  const counts = playlistCounts(playlist)
  const total = playlist.entries.length
  return (
    <Summary
      thumbnailUrl={playlist.entries.find((entry) => entry.thumbnailUrl)?.thumbnailUrl ?? null}
      title={playlist.title ?? playlist.playlistId}
      details={['Playlist', playlist.uploader, `${total} ${total === 1 ? 'video' : 'videos'}`]}
      note={[
        `${counts.selectable} new`,
        `${counts.inLibrary} already in library`,
        counts.unavailable > 0 ? `${counts.unavailable} unavailable` : null,
      ]
        .filter(Boolean)
        .join(' · ')}
    />
  )
}

interface SummaryProps {
  loading?: boolean
  thumbnailUrl?: string | null
  title?: string
  details?: (string | null)[]
  note?: string | null
}

function Summary({ loading, thumbnailUrl, title, details = [], note }: SummaryProps): JSX.Element {
  return (
    <Group
      gap="sm"
      wrap="nowrap"
      p="xs"
      bg="var(--app-color-inset)"
      style={{ borderRadius: 4 }}
      role="status"
    >
      <Box w={96} h={54} style={{ flex: 'none', borderRadius: 4, overflow: 'hidden' }}>
        {loading ? (
          <Skeleton w={96} h={54} />
        ) : thumbnailUrl ? (
          <Image src={thumbnailUrl} alt="" w={96} h={54} fit="cover" />
        ) : (
          <Box
            w={96}
            h={54}
            bg="blue.3"
            c="white"
            style={{ display: 'grid', placeItems: 'center' }}
          >
            <IconPlayerPlayFilled size={20} aria-hidden />
          </Box>
        )}
      </Box>
      <Box miw={0}>
        {loading ? (
          <>
            <Text fz="sm" c="var(--app-color-muted)">
              Looking up link…
            </Text>
            <Skeleton h={10} w={160} mt={6} />
          </>
        ) : (
          <>
            <Text fw={600} truncate>
              {title}
            </Text>
            <Text fz="sm" c="var(--app-color-muted)">
              {details.filter(Boolean).join(' · ')}
            </Text>
            {note && (
              <Text fz="sm" c="var(--app-color-strong)">
                {note}
              </Text>
            )}
          </>
        )}
      </Box>
    </Group>
  )
}
