// Reading yt-dlp's `--flat-playlist -J` output (ADR 0007).
import { z } from 'zod'
import { isLinkablePlaylistId } from '../../shared/names.ts'
import { isHttpUrl, isYoutubeUrl } from '../../shared/url.ts'
import { directPlayAlternative, type VideoFormat } from '../playback.ts'

export interface VideoInfo {
  kind: 'video'
  videoId: string
  title: string | null
  uploader: string | null
  channel: string | null
  durationSec: number | null
  thumbnailUrl: string | null
  webpageUrl: string
  /** The video format to download instead of yt-dlp's own choice (ADR 0017); null to keep that. */
  videoFormat: string | null
}

export interface EntryInfo {
  videoId: string
  url: string
  title: string | null
  uploader: string | null
  channel: string | null
  durationSec: number | null
  thumbnailUrl: string | null
  /** Why the entry can't be downloaded, e.g. "Members only"; null when it can. */
  unavailable: string | null
}

export interface PlaylistInfo {
  kind: 'playlist'
  playlistId: string
  title: string | null
  uploader: string | null
  channel: string | null
  webpageUrl: string
  /** A YouTube playlist a folder can be linked to (ADR 0013). */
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

/** A playlist with no videos to list; a linked-folder check reads it as nothing new. */
export class EmptyPlaylistError extends ProbeError {
  readonly playlist: PlaylistInfo

  constructor(playlist: PlaylistInfo) {
    super('unsupported', 'This playlist has no videos.')
    this.playlist = playlist
  }
}

// Lenient: a field of an unexpected type reads as missing rather than failing the probe.
const text = z.string().min(1).nullable().catch(null)
const number = z.number().nullable().catch(null)

const ThumbnailFields = z.object({
  thumbnails: z.array(z.object({ url: text }).catch({ url: null })).catch([]),
  thumbnail: text,
})

const Entry = z.object({
  _type: text,
  ie_key: text,
  id: text,
  url: text,
  title: text,
  uploader: text,
  channel: text,
  duration: number,
  live_status: text,
  availability: text,
  ...ThumbnailFields.shape,
})
type Entry = z.infer<typeof Entry>

const Format = z.object({
  format_id: text,
  vcodec: text,
  width: number,
  height: number,
  fps: number,
  vbr: number,
  dynamic_range: text,
})
type Format = z.infer<typeof Format>

const Info = z.object({
  ...Entry.shape,
  webpage_url: text,
  entries: z.array(z.unknown()).nullable().catch(null),
  formats: z.array(Format.nullable().catch(null)).catch([]),
})
type Info = z.infer<typeof Info>

// Badges show whether or not cookies give access, so these stay listed but can't be picked.
const UNAVAILABLE_AVAILABILITY = new Map([
  ['premium_only', 'Premium only'],
  ['subscriber_only', 'Members only'],
  ['needs_auth', 'Sign-in required'],
])
const HIDDEN_TITLES = new Set(['[Private video]', '[Deleted video]'])

function thumbnailOf(info: Entry): string | null {
  return info.thumbnails.at(-1)?.url ?? info.thumbnail
}

function unavailableReason(entry: Entry): string | null {
  return UNAVAILABLE_AVAILABILITY.get(entry.availability ?? '') ?? null
}

/** Private, deleted, live and upcoming entries are left out; YouTube's hidden rows have no title. */
function isHiddenEntry(entry: Entry): boolean {
  if (entry.live_status === 'is_live' || entry.live_status === 'is_upcoming') return true
  if (entry.availability === 'private') return true
  // Other sites' extractors often list entries without a title.
  if (entry.title === null) return entry.ie_key === 'Youtube'
  return HIDDEN_TITLES.has(entry.title)
}

/** Nested lists (e.g. a channel's tabs) have a tab or playlist extractor; jobs need an http(s) URL. */
function isVideoEntry(entry: Entry): entry is Entry & { id: string; url: string } {
  if (entry._type === 'playlist') return false
  if (entry.ie_key && /Tab$|Playlist$/.test(entry.ie_key)) return false
  return entry.id !== null && entry.url !== null && isHttpUrl(entry.url)
}

// The id goes into a yt-dlp format expression, so anything that could be syntax there is refused.
const PLAIN_FORMAT_ID = /^[\w.-]+$/

function videoFormatOf(format: Format | null): VideoFormat | null {
  if (!format?.format_id || !format.vcodec || !format.width || !format.height) return null
  return {
    id: format.format_id,
    codec: format.vcodec,
    width: format.width,
    height: format.height,
    frameRate: format.fps,
    bitRate: format.vbr === null ? null : format.vbr * 1000,
    bitDepth: null,
    dynamicRange: format.dynamic_range ?? 'SDR',
  }
}

function chosenVideoFormat(formats: readonly (Format | null)[]): string | null {
  const videos = formats.filter((format) => format?.vcodec !== 'none').map(videoFormatOf)
  // With an unknown best format, nothing can be said to equal it.
  if (!videos.at(-1)) return null
  const id = directPlayAlternative(videos.filter((format) => format !== null))
  return id !== null && PLAIN_FORMAT_ID.test(id) ? id : null
}

function parsePlaylist(info: Info, url: string): PlaylistInfo {
  const { uploader, channel } = info
  const entries: EntryInfo[] = []
  const seen = new Set<string>()
  let hidden = 0
  for (const raw of info.entries ?? []) {
    const parsed = Entry.safeParse(raw)
    if (!parsed.success || !isVideoEntry(parsed.data)) continue
    const entry = parsed.data
    if (isHiddenEntry(entry)) {
      hidden += 1
      continue
    }
    if (seen.has(entry.id)) continue
    seen.add(entry.id)
    entries.push({
      videoId: entry.id,
      url: entry.url,
      title: entry.title,
      // Channel tabs list entries without an uploader; the playlist's own is the best guess.
      uploader: entry.uploader ?? entry.channel ?? uploader,
      channel: entry.channel ?? channel,
      durationSec: entry.duration,
      thumbnailUrl: thumbnailOf(entry),
      unavailable: unavailableReason(entry),
    })
  }
  const playlistId = info.id ?? 'unknown'
  const webpageUrl = info.webpage_url ?? url
  const playlist: PlaylistInfo = {
    kind: 'playlist',
    playlistId,
    title: info.title,
    uploader,
    channel,
    webpageUrl,
    linkable: isYoutubeUrl(webpageUrl) && isLinkablePlaylistId(playlistId),
    entries,
  }
  if (entries.length > 0) return playlist
  if (hidden === 0 && info.entries && info.entries.length > 0) {
    throw new ProbeError('unsupported', 'This link lists playlists, not videos. Open one of them.')
  }
  throw new EmptyPlaylistError(playlist)
}

/** Interprets the probe JSON; throws ProbeError for unsupported or unreadable answers. */
export function parseProbe(stdout: string, url: string): ProbeInfo {
  let json: unknown
  try {
    json = JSON.parse(stdout)
  } catch {
    throw new ProbeError('probe_failed', "yt-dlp's answer couldn't be read.")
  }
  const parsed = Info.safeParse(json)
  if (!parsed.success) throw new ProbeError('probe_failed', "yt-dlp's answer couldn't be read.")
  const info = parsed.data
  if (info._type === 'playlist') return parsePlaylist(info, url)
  if (info._type === 'multi_video') {
    throw new ProbeError('unsupported', "Videos made of several parts aren't supported.")
  }
  if (info.live_status === 'is_live' || info.live_status === 'is_upcoming') {
    throw new ProbeError('unsupported', "Live streams aren't supported.")
  }
  if (!info.id) throw new ProbeError('probe_failed', "yt-dlp didn't report an id for this video.")
  return {
    kind: 'video',
    videoId: info.id,
    title: info.title,
    uploader: info.uploader,
    channel: info.channel,
    durationSec: info.duration,
    thumbnailUrl: info.thumbnail,
    webpageUrl: info.webpage_url ?? url,
    videoFormat: chosenVideoFormat(info.formats),
  }
}
