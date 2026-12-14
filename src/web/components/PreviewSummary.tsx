import { Box, Group, Image, Skeleton, Text } from '@mantine/core'
import { IconPlayerPlayFilled } from '@tabler/icons-react'
import type { JSX } from 'react'

/** "Playlist · uploader · N videos" */
export function playlistDetails(uploader: string | null, total: number): (string | null)[] {
  return ['Playlist', uploader, `${total} ${total === 1 ? 'video' : 'videos'}`]
}

export interface PreviewSummaryProps {
  loading?: boolean
  /** Shown while loading. */
  loadingText?: string
  thumbnailUrl?: string | null
  title?: string
  details?: (string | null)[]
  note?: string | null
}

/** What a link or playlist is, in an inset box: thumbnail, title, details and a note. */
export function PreviewSummary({
  loading,
  loadingText = 'Looking up link…',
  thumbnailUrl,
  title,
  details = [],
  note,
}: PreviewSummaryProps): JSX.Element {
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
              {loadingText}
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
