// Reading yt-dlp's `--flat-playlist -J` output (ADR 0008).
import { isLinkablePlaylistId } from '../../shared/names.ts'
import { isHttpUrl, isYoutubeUrl } from '../../shared/url.ts'

export interface VideoInfo {
  kind: 'video'
  videoId: string
  title: string | null
  uploader: string | null
  channel: string | null
  durationSec: number | null
  thumbnailUrl: string | null
  webpageUrl: string
}

export interface EntryInfo {
  videoId: string
  url: string
  title: string | null
  uploader: string | null
  channel: string | null
  durationSec: number | null
  thumbnailUrl: string | null
  /** Why the entry can't be downloaded, e.g. "Private"; null when it can. */
  unavailable: string | null
}

export interface PlaylistInfo {
  kind: 'playlist'
  playlistId: string
  title: string | null
  uploader: string | null
  channel: string | null
  webpageUrl: string
  /** A YouTube playlist a folder can be linked to (ADR 0016). */
  linkable: boolean
  entries: EntryInfo[]
}

export type ProbeInfo = VideoInfo | PlaylistInfo

export class ProbeError extends Error {
  readonly code: 'unsupported' | 'probe_failed'

  constructor(code: 'unsupported' | 'probe_failed', message: string) {
    super(message)
    this.code = code
  }
}

type Json = Record<string, unknown>

const stringOrNull = (value: unknown) => (typeof value === 'string' && value ? value : null)
const numberOrNull = (value: unknown) => (typeof value === 'number' ? value : null)

const UNAVAILABLE_TITLES: Record<string, string> = {
  '[Private video]': 'Private',
  '[Deleted video]': 'Deleted',
}
const UNAVAILABLE_AVAILABILITY: Record<string, string> = {
  private: 'Private',
  premium_only: 'Premium only',
  subscriber_only: 'Members only',
  needs_auth: 'Sign-in required',
}
const UNAVAILABLE_LIVE: Record<string, string> = { is_live: 'Live', is_upcoming: 'Upcoming' }

function thumbnailOf(info: Json): string | null {
  const thumbnails = Array.isArray(info.thumbnails) ? (info.thumbnails as Json[]) : []
  return stringOrNull(thumbnails.at(-1)?.url) ?? stringOrNull(info.thumbnail)
}

function unavailableReason(entry: Json): string | null {
  return (
    UNAVAILABLE_LIVE[entry.live_status as string] ??
    UNAVAILABLE_AVAILABILITY[entry.availability as string] ??
    UNAVAILABLE_TITLES[entry.title as string] ??
    null
  )
}

/** Nested lists (e.g. a channel's tabs) have a tab or playlist extractor; jobs need an http(s) URL. */
function isVideoEntry(entry: Json): boolean {
  if (entry._type === 'playlist') return false
  const ieKey = stringOrNull(entry.ie_key)
  if (ieKey && /Tab$|Playlist$/.test(ieKey)) return false
  return (
    typeof entry.id === 'string' &&
    entry.id !== '' &&
    typeof entry.url === 'string' &&
    isHttpUrl(entry.url)
  )
}

function parsePlaylist(info: Json, url: string): PlaylistInfo {
  const uploader = stringOrNull(info.uploader)
  const channel = stringOrNull(info.channel)
  const entries: EntryInfo[] = []
  const seen = new Set<string>()
  for (const entry of Array.isArray(info.entries) ? (info.entries as Json[]) : []) {
    if (!entry || typeof entry !== 'object' || !isVideoEntry(entry)) continue
    const videoId = entry.id as string
    if (seen.has(videoId)) continue
    seen.add(videoId)
    entries.push({
      videoId,
      url: entry.url as string,
      title: stringOrNull(entry.title),
      // Channel tabs list entries without an uploader; the playlist's own is the best guess.
      uploader: stringOrNull(entry.uploader) ?? stringOrNull(entry.channel) ?? uploader,
      channel: stringOrNull(entry.channel) ?? channel,
      durationSec: numberOrNull(entry.duration),
      thumbnailUrl: thumbnailOf(entry),
      unavailable: unavailableReason(entry),
    })
  }
  if (entries.length === 0) {
    throw new ProbeError(
      'unsupported',
      Array.isArray(info.entries) && info.entries.length > 0
        ? 'This link lists playlists, not videos — open one of them.'
        : 'This playlist has no videos.',
    )
  }
  const playlistId = stringOrNull(info.id) ?? 'unknown'
  const webpageUrl = stringOrNull(info.webpage_url) ?? url
  return {
    kind: 'playlist',
    playlistId,
    title: stringOrNull(info.title),
    uploader,
    channel,
    webpageUrl,
    linkable: isYoutubeUrl(webpageUrl) && isLinkablePlaylistId(playlistId),
    entries,
  }
}

/** Interprets the probe JSON; throws ProbeError for unsupported or unreadable answers. */
export function parseProbe(stdout: string, url: string): ProbeInfo {
  let info: Json
  try {
    info = JSON.parse(stdout) as Json
  } catch {
    throw new ProbeError('probe_failed', "yt-dlp's answer couldn't be read.")
  }
  if (typeof info !== 'object' || info === null) {
    throw new ProbeError('probe_failed', "yt-dlp's answer couldn't be read.")
  }
  if (info._type === 'playlist') return parsePlaylist(info, url)
  if (info._type === 'multi_video') {
    throw new ProbeError('unsupported', "Videos made of several parts aren't supported.")
  }
  if (info.live_status === 'is_live' || info.live_status === 'is_upcoming') {
    throw new ProbeError('unsupported', "Live streams aren't supported.")
  }
  if (typeof info.id !== 'string' || !info.id) {
    throw new ProbeError('probe_failed', "yt-dlp didn't report an id for this video.")
  }
  return {
    kind: 'video',
    videoId: info.id,
    title: stringOrNull(info.title),
    uploader: stringOrNull(info.uploader),
    channel: stringOrNull(info.channel),
    durationSec: numberOrNull(info.duration),
    thumbnailUrl: stringOrNull(info.thumbnail),
    webpageUrl: stringOrNull(info.webpage_url) ?? url,
  }
}
