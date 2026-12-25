// What the Plex app on Apple TV plays without transcoding (ADR 0017).

export interface VideoTraits {
  /** ffprobe's `codec_name` or yt-dlp's `vcodec`. */
  codec: string
  width: number
  height: number
  frameRate: number | null
  /** Bits/s. */
  bitRate: number | null
  bitDepth: number | null
}

interface Limits {
  width: number
  height: number
  frameRate?: number
  bitRate?: number
  bitDepth?: number
}

const FULL_HD = { width: 1920, height: 1080 }
export const MAX_FRAME: { width: number; height: number } = { width: 3840, height: 2160 }

// The limits the app sends the Plex server.
const LIMITS: readonly [RegExp, Limits][] = [
  [/^av0?1/, { ...FULL_HD, frameRate: 30, bitRate: 12_000_000, bitDepth: 10 }],
  [/^vp0?9/, FULL_HD],
  [/^(?:h264|avc)/, MAX_FRAME],
  [/^(?:hevc|h265|hev1|hvc1)/, MAX_FRAME],
]

/** Whether the video direct plays; null for a codec whose limits aren't known. */
export function directPlays(video: VideoTraits): boolean | null {
  const limits = LIMITS.find(([codec]) => codec.test(video.codec))?.[1]
  if (!limits) return null
  const within = (value: number | null, limit: number | undefined): boolean =>
    value === null || limit === undefined || value <= limit
  return (
    video.width <= limits.width &&
    video.height <= limits.height &&
    // Measured rates are averages, a hair off the nominal one (30.000008).
    within(video.frameRate === null ? null : Math.round(video.frameRate), limits.frameRate) &&
    within(video.bitRate, limits.bitRate) &&
    within(video.bitDepth, limits.bitDepth)
  )
}

export interface VideoFormat extends VideoTraits {
  id: string
  /** yt-dlp's `dynamic_range`, e.g. "SDR" or "HDR10". */
  dynamicRange: string
}

/**
 * The format to download instead of the best one: as large, as smooth and with the same dynamic
 * range, but direct playing (ADR 0017). Null when the best plays already or nothing equal does. `formats` is worst to best.
 */
export function directPlayAlternative(formats: readonly VideoFormat[]): string | null {
  const best = formats.at(-1)
  if (!best || directPlays(best) !== false) return null
  const alternative = formats.findLast(
    (format) =>
      format.width === best.width &&
      format.height === best.height &&
      format.dynamicRange === best.dynamicRange &&
      Math.round(format.frameRate ?? 0) >= Math.round(best.frameRate ?? 0) &&
      directPlays(format),
  )
  return alternative?.id ?? null
}
