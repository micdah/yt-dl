// Media metadata and thumbnails via ffprobe/ffmpeg (ADR 0010).
import { stat } from 'node:fs/promises'
import { isHttpUrl } from '../../shared/url.ts'
import { runToCompletion } from '../process.ts'

export interface MediaInfo {
  durationSec: number | null
  /** From the `purl`/`comment` tag that `--embed-metadata` writes. */
  sourceUrl: string | null
  /** Stream index of an embedded cover image. */
  coverStream: number | null
  hasVideo: boolean
}

export interface MediaTool {
  probe(file: string): Promise<MediaInfo>
  /** Writes a JPEG to `out`; false when the file has no picture to take one from. */
  thumbnail(file: string, out: string, info: MediaInfo): Promise<boolean>
}

const THUMBNAIL_WIDTH = 480

interface FfprobeOutput {
  format?: { duration?: string; tags?: Record<string, string> }
  streams?: { index: number; codec_type?: string; disposition?: { attached_pic?: number } }[]
}

export function createFfmpegMediaTool(): MediaTool {
  return {
    async probe(file) {
      const run = await runToCompletion(
        'ffprobe',
        ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', '--', file],
        { timeoutMs: 30_000 },
      )
      if (run.code !== 0) throw new Error(`ffprobe failed: ${run.stderr}`)
      const output = JSON.parse(run.stdout) as FfprobeOutput
      const tags = Object.fromEntries(
        Object.entries(output.format?.tags ?? {}).map(([key, value]) => [key.toLowerCase(), value]),
      )
      const duration = Number(output.format?.duration)
      const streams = output.streams ?? []
      const cover = streams.find((stream) => stream.disposition?.attached_pic === 1)
      return {
        durationSec: Number.isFinite(duration) ? duration : null,
        sourceUrl: [tags.purl, tags.comment].find((value) => value && isHttpUrl(value)) ?? null,
        coverStream: cover?.index ?? null,
        hasVideo: streams.some(
          (stream) => stream.codec_type === 'video' && stream.disposition?.attached_pic !== 1,
        ),
      }
    },

    async thumbnail(file, out, info) {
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
      const run = await runToCompletion('ffmpeg', ['-v', 'error', '-y', ...args], {
        timeoutMs: 60_000,
      })
      if (run.code !== 0) return false
      return ((await stat(out).catch(() => null))?.size ?? 0) > 0
    },
  }
}
