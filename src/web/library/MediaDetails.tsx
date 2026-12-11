import { Badge, Group, SimpleGrid, Text } from '@mantine/core'
import type { JSX, ReactNode } from 'react'
import type { LibraryFile, MediaDetails } from '../../shared/schemas/index.ts'
import { formatBytes, formatDate, formatDay, formatDuration } from '../lib/format.ts'
import { isFullDate } from '../lib/library.ts'
import {
  channelsLabel,
  codecLabel,
  colourLabel,
  formatBitrate,
  formatFrameRate,
  formatSampleRate,
  languageLabel,
  resolutionLabel,
  summaryVideo,
} from '../lib/media.ts'
import classes from './MediaDetails.module.css'

interface Chip {
  label: string
  accent?: boolean
}

const join = (...parts: (string | null | undefined | false)[]): string =>
  parts.filter(Boolean).join(' · ')

function summaryChips(file: LibraryFile, { audio }: MediaDetails): Chip[] {
  const video = summaryVideo(file)
  const chips: Chip[] = []
  if (video) {
    chips.push({ label: resolutionLabel(video.width, video.height), accent: true })
    chips.push({
      label: join(
        codecLabel(video.codec),
        (video.bitDepth ?? 0) > 8 && `${video.bitDepth}-bit`,
        video.hdr,
      ),
    })
    if (video.frameRate) chips.push({ label: formatFrameRate(video.frameRate) })
    if (audio) chips.push({ label: join(codecLabel(audio.codec), channelsLabel(audio)) })
  } else if (audio) {
    chips.push({ label: join(codecLabel(audio.codec), audio.profile, channelsLabel(audio)) })
    if (audio.sampleRate) chips.push({ label: formatSampleRate(audio.sampleRate) })
    if (audio.bitRate) chips.push({ label: formatBitrate(audio.bitRate) })
  }
  return chips
}

export function MediaChips({
  file,
  media,
}: {
  file: LibraryFile
  media: MediaDetails
}): JSX.Element {
  return (
    <Group gap={6}>
      {summaryChips(file, media).map((chip) => (
        <Badge
          key={chip.label}
          variant="light"
          color={chip.accent ? 'blue' : 'gray'}
          c={chip.accent ? 'var(--app-color-accent)' : 'var(--app-color-strong)'}
          radius="xl"
          size="lg"
          tt="none"
          fw={600}
        >
          {chip.label}
        </Badge>
      ))}
    </Group>
  )
}

/** A value with a dimmed secondary part, e.g. "AV1" + "Main". */
function withNote(value: string, note: string | null | undefined): ReactNode {
  if (!note) return value
  return (
    <>
      {value}{' '}
      <Text span fz="xs" c="var(--app-color-muted)">
        {note}
      </Text>
    </>
  )
}

type Row = [label: string, value: ReactNode | null | undefined | false]

function Section({ title, rows }: { title: string; rows: Row[] }): JSX.Element {
  return (
    <section aria-label={title}>
      <h3 className={classes.heading}>{title}</h3>
      <dl className={classes.list}>
        {rows
          .filter(([, value]) => value !== null && value !== undefined && value !== false)
          .map(([label, value]) => (
            <div key={label} className={classes.row}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
      </dl>
    </section>
  )
}

export function MediaDetailsGrid({
  file,
  media,
  extension,
}: {
  file: LibraryFile
  media: MediaDetails
  extension: string
}): JSX.Element {
  const { video, audio } = media
  return (
    <SimpleGrid cols={{ base: 1, xs: video && audio ? 3 : 2 }} spacing="lg" verticalSpacing="md">
      <Section
        title="File"
        rows={[
          ['Container', withNote(extension, media.formatName)],
          ['Size', formatBytes(file.size)],
          ['Duration', file.durationSec !== null && formatDuration(file.durationSec)],
          ['Bitrate', media.bitRate && formatBitrate(media.bitRate)],
          ['Added', formatDate(file.createdAt)],
          ['Title', media.title],
          ['Uploader', media.artist],
          ['Uploaded', media.date && formatTagDate(media.date)],
          ['Chapters', media.chapters > 0 && String(media.chapters)],
        ]}
      />
      {video && (
        <Section
          title="Video"
          rows={[
            ['Codec', withNote(codecLabel(video.codec), video.profile)],
            ['Resolution', withNote(`${video.width} × ${video.height}`, video.aspectRatio)],
            ['Frame rate', video.frameRate && formatFrameRate(video.frameRate)],
            ['Bitrate', video.bitRate && formatBitrate(video.bitRate)],
            ['Colour', colourLabel(video)],
          ]}
        />
      )}
      {audio && (
        <Section
          title="Audio"
          rows={[
            ['Codec', withNote(codecLabel(audio.codec), audio.profile)],
            ['Channels', channelsLabel(audio)],
            ['Sample rate', audio.sampleRate && formatSampleRate(audio.sampleRate)],
            ['Bitrate', audio.bitRate && formatBitrate(audio.bitRate)],
            ['Language', audio.language && languageLabel(audio.language)],
          ]}
        />
      )}
    </SimpleGrid>
  )
}

/** Full dates read like the rest of the UI; partial ones ("2014") stay as tagged. Noon UTC keeps the day in any time zone. */
function formatTagDate(date: string): string {
  return isFullDate(date) ? formatDay(date) : date
}
