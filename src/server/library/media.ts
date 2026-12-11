// Media metadata and thumbnails via ffprobe/ffmpeg (ADR 0010).
import { stat } from 'node:fs/promises'
import { z } from 'zod'
import type { AudioDetails, MediaDetails, VideoDetails } from '../../shared/schemas/index.ts'
import { isHttpUrl } from '../../shared/url.ts'
import { type Logger, silentLogger } from '../logging/logger.ts'
import { runToCompletion } from '../process.ts'

export interface MediaInfo {
  durationSec: number | null
  /** From the `purl`/`comment` tag that `--embed-metadata` writes. */
  sourceUrl: string | null
  /** Stream index of an embedded cover image. */
  coverStream: number | null
  hasVideo: boolean
  details: MediaDetails
}

export interface MediaTool {
  probe(file: string): Promise<MediaInfo>
  /** Writes a JPEG to `out`; false when the file has no picture to take one from. */
  thumbnail(file: string, out: string, info: MediaInfo): Promise<boolean>
}

const THUMBNAIL_WIDTH = 480

// Lenient: a field of an unexpected type reads as missing rather than failing the probe.
const optional = <T extends z.ZodType>(schema: T): z.ZodCatch<z.ZodOptional<T>> =>
  schema.optional().catch(undefined)
const string = optional(z.string())
const number = optional(z.number())
const Tags = optional(z.record(z.string(), z.string().catch('')))
type Tags = z.infer<typeof Tags>

const FfprobeStream = z.object({
  index: number,
  codec_name: string,
  codec_type: string,
  profile: string,
  width: number,
  height: number,
  display_aspect_ratio: string,
  avg_frame_rate: string,
  r_frame_rate: string,
  bit_rate: string,
  bits_per_raw_sample: string,
  pix_fmt: string,
  color_transfer: string,
  sample_rate: string,
  channels: number,
  channel_layout: string,
  disposition: optional(z.object({ default: number, attached_pic: number })),
  tags: Tags,
})
type FfprobeStream = z.infer<typeof FfprobeStream>

const FfprobeOutput = z
  .object({
    format: optional(
      z.object({ format_long_name: string, duration: string, bit_rate: string, tags: Tags }),
    ),
    streams: optional(z.array(FfprobeStream.catch({}))),
    chapters: optional(z.array(z.unknown())),
  })
  .catch({})
/** ffprobe's `-print_format json` output, as far as it is read here. */
export type FfprobeOutput = z.input<typeof FfprobeOutput>

/** ffprobe and ffmpeg; failures are logged here, where their stderr is known (ADR 0019). */
export function createFfmpegMediaTool(log: Logger = silentLogger): MediaTool {
  return {
    async probe(file: string): Promise<MediaInfo> {
      log.debug({ file }, `Running ffprobe on ${file}`)
      const run = await runToCompletion(
        'ffprobe',
        [
          '-v',
          'error',
          '-print_format',
          'json',
          '-show_format',
          '-show_streams',
          '-show_chapters',
          '--',
          file,
        ],
        { timeoutMs: 30_000 },
      )
      if (run.code !== 0) {
        log.warn(
          { file, code: run.code, stderr: run.stderr.trim() || undefined },
          `Couldn't read media details of ${file}`,
        )
        throw new Error(`ffprobe failed: ${run.stderr}`)
      }
      try {
        return parseFfprobe(JSON.parse(run.stdout))
      } catch (error) {
        log.warn({ file, err: error }, `Couldn't read ffprobe's answer for ${file}`)
        throw error
      }
    },

    async thumbnail(file: string, out: string, info: MediaInfo): Promise<boolean> {
      const output = ['-vf', `scale=${THUMBNAIL_WIDTH}:-2`, '-f', 'image2', '-c:v', 'mjpeg', out]
      let args: string[]
      if (info.coverStream !== null) {
        args = ['-i', file, '-map', `0:${info.coverStream}`, '-frames:v', '1', ...output]
      } else if (info.hasVideo) {
        const seek = info.durationSec ? info.durationSec * 0.1 : 0
        args = ['-ss', seek.toFixed(2), '-i', file, '-frames:v', '1', ...output]
      } else {
        return false
      }
      log.debug({ file }, `Running ffmpeg for a thumbnail of ${file}`)
      const run = await runToCompletion('ffmpeg', ['-v', 'error', '-y', ...args], {
        timeoutMs: 60_000,
      })
      if (run.code !== 0) {
        log.warn(
          { file, code: run.code, stderr: run.stderr.trim() || undefined },
          `Couldn't make a thumbnail of ${file}`,
        )
        return false
      }
      return ((await stat(out).catch(() => null))?.size ?? 0) > 0
    },
  }
}

export function parseFfprobe(json: unknown): MediaInfo {
  const output = FfprobeOutput.parse(json)
  const tags = lowerCaseKeys(output.format?.tags)
  const streams = output.streams ?? []
  const cover = streams.find((stream) => stream.disposition?.attached_pic === 1)
  const video = streams.find(
    (stream) => stream.codec_type === 'video' && stream.disposition?.attached_pic !== 1,
  )
  const audioStreams = streams.filter((stream) => stream.codec_type === 'audio')
  const audio = audioStreams.find((stream) => stream.disposition?.default === 1) ?? audioStreams[0]
  return {
    durationSec: positive(output.format?.duration),
    sourceUrl: [tags.purl, tags.comment].find((value) => value && isHttpUrl(value)) ?? null,
    coverStream: cover?.index ?? null,
    hasVideo: video !== undefined,
    details: {
      formatName: text(output.format?.format_long_name),
      bitRate: positive(output.format?.bit_rate),
      title: text(tags.title),
      artist: text(tags.artist),
      date: tagDate(tags.date),
      chapters: output.chapters?.length ?? 0,
      video: video ? videoDetails(video) : null,
      audio: audio ? audioDetails(audio) : null,
    },
  }
}

function videoDetails(stream: FfprobeStream): VideoDetails | null {
  if (!stream.codec_name || !stream.width || !stream.height) return null
  const pixelFormat = stream.pix_fmt ?? ''
  return {
    codec: stream.codec_name,
    profile: text(stream.profile),
    width: stream.width,
    height: stream.height,
    aspectRatio: /^[1-9]\d*:[1-9]\d*$/.test(stream.display_aspect_ratio ?? '')
      ? (stream.display_aspect_ratio ?? null)
      : null,
    frameRate: fraction(stream.avg_frame_rate) ?? fraction(stream.r_frame_rate),
    bitRate: positive(stream.bit_rate),
    bitDepth: positive(stream.bits_per_raw_sample) ?? bitDepthOf(pixelFormat),
    chroma: chromaOf(pixelFormat),
    hdr: HDR_TRANSFERS.get(stream.color_transfer ?? '') ?? null,
  }
}

function audioDetails(stream: FfprobeStream): AudioDetails | null {
  if (!stream.codec_name) return null
  const language = text(lowerCaseKeys(stream.tags).language)
  return {
    codec: stream.codec_name,
    profile: text(stream.profile),
    channels: stream.channels && stream.channels > 0 ? stream.channels : null,
    channelLayout: text(stream.channel_layout),
    sampleRate: positive(stream.sample_rate),
    bitRate: positive(stream.bit_rate),
    language: language === 'und' ? null : language,
  }
}

const HDR_TRANSFERS = new Map<string, 'HDR10' | 'HLG'>([
  ['smpte2084', 'HDR10'],
  ['arib-std-b67', 'HLG'],
])

function lowerCaseKeys(tags: Tags): Record<string, string> {
  return Object.fromEntries(
    Object.entries(tags ?? {}).map(([key, value]) => [key.toLowerCase(), value]),
  )
}

function text(value: string | undefined): string | null {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

function positive(value: string | undefined): number | null {
  const number = Number(value)
  return value !== undefined && Number.isFinite(number) && number > 0 ? number : null
}

/** "30000/1001" -> 29.97...; null for "0/0". */
function fraction(value: string | undefined): number | null {
  const [numerator, denominator] = (value ?? '').split('/').map(Number)
  if (!numerator || !denominator || !Number.isFinite(numerator / denominator)) return null
  return numerator / denominator
}

/** yt-dlp writes upload dates as "YYYYMMDD". */
function tagDate(value: string | undefined): string | null {
  const date = text(value)
  const compact = date?.match(/^(\d{4})(\d{2})(\d{2})$/)
  return compact ? `${compact[1]}-${compact[2]}-${compact[3]}` : date
}

/**
 * yuv420p10le, gray10le, p010le -> 10. Formats without an endianness suffix are 8-bit or less;
 * other endian formats (rgb48le...) count bits per pixel, so their depth is unknown here.
 */
function bitDepthOf(pixelFormat: string): number | null {
  if (!pixelFormat) return null
  const depth = pixelFormat.match(/(?:^p0|p|gray)(\d{1,2})(?:le|be)$/)
  if (depth) return Number(depth[1])
  return /(?:le|be)$/.test(pixelFormat) ? null : 8
}

const SEMI_PLANAR_420 = /^(?:nv12|nv21|p010|p016)/

/** yuv420p / yuvj420p / yuva420p10le / nv12 -> "4:2:0". */
function chromaOf(pixelFormat: string): string | null {
  if (SEMI_PLANAR_420.test(pixelFormat)) return '4:2:0'
  const subsampling = pixelFormat.match(/^yuv[aj]?(4[0-4]{2})/)
  if (!subsampling?.[1]) return null
  return subsampling[1].split('').join(':')
}
