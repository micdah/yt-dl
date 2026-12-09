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
import { IconArrowBackUp, IconDownload, IconPlayerPlayFilled } from '@tabler/icons-react'
import { type FormEvent, useState } from 'react'
import { SuffixInput } from '../components/SuffixInput.tsx'
import { useCreateJob } from '../data/queries.ts'
import { formatDuration, isHttpUrl } from '../lib/format.ts'
import { type PreviewState, useNameSuggestion } from './useNameSuggestion.ts'

export function DownloadForm() {
  const [url, setUrl] = useState('')
  const suggestion = useNameSuggestion(url.trim())
  const createJob = useCreateJob()
  const urlIsValid = isHttpUrl(url.trim())
  const urlError =
    url.trim() !== '' && !urlIsValid ? 'Enter a full link starting with https://' : undefined
  const { preview } = suggestion

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!urlIsValid) return
    const submitted = url.trim()
    createJob.mutate(
      { url: submitted, customName: suggestion.customName },
      // Keep a URL the user started typing while the request was in flight.
      { onSuccess: () => setUrl((current) => (current.trim() === submitted ? '' : current)) },
    )
  }

  return (
    <Paper component="form" onSubmit={submit} withBorder shadow="xs" radius="md" p="lg">
      <Stack gap="md">
        <Title order={2} size="h4">
          New download
        </Title>
        <TextInput
          label="Video URL"
          type="url"
          inputMode="url"
          placeholder="https://www.youtube.com/watch?v=…"
          value={url}
          onChange={(event) => setUrl(event.currentTarget.value)}
          error={urlError}
          autoComplete="off"
        />
        <Preview state={preview} />
        <SuffixInput
          id="file-name"
          label={
            <>
              File name{' '}
              {suggestion.edited && (
                <Text span c="blue.9" fz="xs" fw={400}>
                  · edited
                </Text>
              )}
            </>
          }
          value={suggestion.name}
          onChange={suggestion.setName}
          suffix={preview.status === 'ready' ? preview.preview.suffix : ' [video ID].mp4'}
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
          <Text c="red.9" fz="sm">
            {createJob.error.message}
          </Text>
        )}
        <Group justify="flex-end">
          <Button
            type="submit"
            size="md"
            leftSection={<IconDownload size={18} />}
            disabled={!urlIsValid}
            loading={createJob.isPending}
          >
            Download
          </Button>
        </Group>
      </Stack>
    </Paper>
  )
}

function Preview({ state }: { state: PreviewState }) {
  if (state.status === 'idle') return null
  if (state.status === 'error') {
    return (
      <Text c="red.9" fz="sm" role="status">
        {state.message.replace(/\.?$/, '.')}
        {state.mayStillWork && ' You can still try to download it.'}
      </Text>
    )
  }
  const loading = state.status === 'loading'
  const preview = loading ? null : state.preview
  return (
    <Group gap="sm" wrap="nowrap" p="xs" bg="gray.0" style={{ borderRadius: 4 }} role="status">
      <Box w={96} h={54} style={{ flex: 'none', borderRadius: 4, overflow: 'hidden' }}>
        {loading ? (
          <Skeleton w={96} h={54} />
        ) : preview?.thumbnailUrl ? (
          <Image src={preview.thumbnailUrl} alt="" w={96} h={54} fit="cover" />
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
            <Text fz="sm" c="gray.7">
              Looking up video…
            </Text>
            <Skeleton h={10} w={160} mt={6} />
          </>
        ) : (
          <>
            <Text fw={600} truncate>
              {preview?.title ?? preview?.videoId}
            </Text>
            <Text fz="sm" c="gray.7">
              {[
                preview?.uploader,
                preview?.durationSec != null ? formatDuration(preview.durationSec) : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </>
        )}
      </Box>
    </Group>
  )
}
