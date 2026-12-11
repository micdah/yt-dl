import type { AudioDetails, LibraryFile, VideoDetails } from '../../shared/schemas/index.ts'

/** Audio files (by extension) are summarised as audio even when they hold a picture stream. */
export function summaryVideo(file: LibraryFile): VideoDetails | null {
  return file.kind === 'video' ? (file.media?.video ?? null) : null
}

const CODEC_LABELS: Record<string, string> = {
  av1: 'AV1',
  vp9: 'VP9',
  vp8: 'VP8',
  h264: 'H.264',
  hevc: 'HEVC',
  mpeg4: 'MPEG-4',
  mpeg2video: 'MPEG-2',
  opus: 'Opus',
  aac: 'AAC',
  mp3: 'MP3',
  flac: 'FLAC',
  vorbis: 'Vorbis',
  ac3: 'AC-3',
  eac3: 'E-AC-3',
  alac: 'ALAC',
}

export function codecLabel(codec: string): string {
  return CODEC_LABELS[codec] ?? (codec.startsWith('pcm_') ? 'PCM' : codec.toUpperCase())
}

const STANDARD_HEIGHTS = [4320, 2160, 1440, 1080, 720, 576, 480, 360, 240, 144]

/**
 * The 16:9 height the frame fits in, so portrait (1080×1920) and cropped widescreen (3840×1608)
 * read like their landscape equivalents.
 */
export function resolutionLabel(width: number, height: number): string {
  const long = Math.max(width, height)
  const short = Math.min(width, height)
  const equivalent = Math.round(Math.max(short, (long * 9) / 16))
  const standard = STANDARD_HEIGHTS.find((value) => Math.abs(equivalent - value) <= value * 0.05)
  const nominal = standard ?? equivalent
  if (nominal === 4320) return '8K'
  if (nominal === 2160) return '4K'
  return `${nominal}p`
}

export function formatBitrate(bitsPerSecond: number): string {
  if (bitsPerSecond >= 1_000_000) {
    const mbps = bitsPerSecond / 1_000_000
    return `${mbps.toFixed(mbps >= 100 ? 0 : 1)} Mb/s`
  }
  return `${Math.round(bitsPerSecond / 1000)} kb/s`
}

export function formatFrameRate(fps: number): string {
  return `${Number.isInteger(Math.round(fps * 100) / 100) ? Math.round(fps) : fps.toFixed(2)} fps`
}

export function formatSampleRate(hz: number): string {
  return `${Number((hz / 1000).toFixed(1))} kHz`
}

const CHANNEL_LAYOUTS: Record<string, string> = { mono: 'Mono', stereo: 'Stereo' }

export function channelsLabel(
  audio: Pick<AudioDetails, 'channels' | 'channelLayout'>,
): string | null {
  const layout = audio.channelLayout?.replace(/\(.*\)$/, '') ?? null
  if (layout && CHANNEL_LAYOUTS[layout]) return CHANNEL_LAYOUTS[layout]
  if (layout && /^\d+\.\d+$/.test(layout)) return layout
  if (audio.channels === 1) return 'Mono'
  if (audio.channels === 2) return 'Stereo'
  return audio.channels ? `${audio.channels} ch` : null
}

/** "10-bit 4:2:0 · HDR10"; null when nothing is known. */
export function colourLabel(video: VideoDetails): string | null {
  const format = [video.bitDepth ? `${video.bitDepth}-bit` : null, video.chroma]
    .filter(Boolean)
    .join(' ')
  return [format, video.hdr].filter(Boolean).join(' · ') || null
}

const languageNames = new Intl.DisplayNames(['en'], { type: 'language' })

export function languageLabel(tag: string): string {
  try {
    return languageNames.of(tag) ?? tag
  } catch {
    return tag
  }
}
