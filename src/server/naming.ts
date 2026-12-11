// File naming rules (ADR 0007).
import { extname } from 'node:path'
import { linkedFolderName, splitPlaylistSuffix } from '../shared/names.ts'

export const MEDIA_EXTENSIONS = new Set([
  '.mp4',
  '.m4v',
  '.mkv',
  '.webm',
  '.mov',
  '.avi',
  '.flv',
  '.3gp',
  '.ts',
  '.mpg',
  '.mpeg',
  '.wmv',
  '.m4a',
  '.mp3',
  '.opus',
  '.ogg',
  '.flac',
  '.wav',
  '.aac',
])
export const AUDIO_EXTENSIONS = new Set(['.m4a', '.mp3', '.opus', '.ogg', '.flac', '.wav', '.aac'])

const BASE_BUDGET_BYTES = 200
const ID_BUDGET_BYTES = 64
const FOLDER_BUDGET_BYTES = 100
const SEPARATOR = ' - '

const LOOK_ALIKES: Record<string, string> = {
  '/': '⧸',
  '\\': '⧹',
  ':': '：',
  '*': '＊',
  '?': '？',
  '"': '＂',
  '<': '＜',
  '>': '＞',
  '|': '｜',
}
const WINDOWS_DEVICE_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i

const byteLength = (text: string): number => Buffer.byteLength(text, 'utf8')

/** Folder order wherever "the first by name" decides (ADR 0015): case-insensitive, numbers by value. */
export const compareFolderNames: (a: string, b: string) => number = new Intl.Collator(undefined, {
  sensitivity: 'base',
  numeric: true,
}).compare

function clean(text: string): string {
  return text
    .replace(/[/\\:*?"<>|]/g, (char) => LOOK_ALIKES[char] ?? char)
    .replace(/\s+/g, ' ')
    .replace(/\p{Cc}/gu, '')
}

function truncateBytes(text: string, maxBytes: number): string {
  let result = ''
  for (const codePoint of text) {
    if (byteLength(result + codePoint) > maxBytes) break
    result += codePoint
  }
  return result
}

function finish(text: string): string | null {
  const trimmed = text.replace(/^[\s.]+|[\s.]+$/g, '')
  if (!trimmed) return null
  return WINDOWS_DEVICE_NAME.test(trimmed) ? `_${trimmed}` : trimmed
}

/** Sanitises a user-supplied base name (custom name or rename); null when nothing usable remains. */
export function sanitiseBaseName(text: string): string | null {
  return finish(truncateBytes(clean(text), BASE_BUDGET_BYTES))
}

/**
 * Sanitises a folder name (ADR 0015); null when nothing usable remains. A playlist link's
 * ` [<id>]` (ADR 0016) is kept whole: the label is truncated to make room for it.
 */
export function sanitiseFolderName(text: string): string | null {
  const cleaned = clean(text)
  const { label, playlistId } = splitPlaylistSuffix(cleaned.trimEnd())
  if (!playlistId) return finish(truncateBytes(cleaned, FOLDER_BUDGET_BYTES))
  const suffix = linkedFolderName('', playlistId)
  const base = finish(truncateBytes(label, FOLDER_BUDGET_BYTES - byteLength(suffix)))
  return base && base + suffix
}

/**
 * A playlist's default folder (ADR 0016): the folder already linked to it, else a new one named
 * after the playlist, linked when it can be. Null when the playlist has no usable name.
 */
export function playlistFolder(
  playlist: { playlistId: string; linkable: boolean; title: string | null },
  folders: readonly string[],
): string | null {
  const linked = playlist.linkable
    ? [...folders]
        .sort(compareFolderNames)
        .find((name) => splitPlaylistSuffix(name).playlistId === playlist.playlistId)
    : undefined
  if (linked) return linked
  const label = playlist.title && sanitiseFolderName(playlist.title)
  if (!label) return null
  return playlist.linkable
    ? sanitiseFolderName(linkedFolderName(label, playlist.playlistId))
    : label
}

/** The uploader's folder for a download: its uploader, else its channel; null with neither. */
export function defaultFolder(video: Pick<VideoIdentity, 'uploader' | 'channel'>): string | null {
  const who = video.uploader || video.channel
  return who ? sanitiseFolderName(who) : null
}

export function stripMediaExtension(text: string): string {
  const ext = extname(text)
  return MEDIA_EXTENSIONS.has(ext.toLowerCase()) ? text.slice(0, -ext.length) : text
}

export interface VideoIdentity {
  id: string
  title: string | null
  uploader: string | null
  channel: string | null
}

/** "<uploader> - <title>"; ` - ` inside the uploader becomes an en dash (U+2013) so the first ` - ` always ends it. */
export function inferredBaseName(video: VideoIdentity): string {
  const who = clean(video.uploader || video.channel || 'Unknown').replaceAll(SEPARATOR, ' – ')
  const what = clean(video.title || video.id)
  // The title is truncated first; the uploader only when it alone would take over half the budget.
  const whoPart =
    byteLength(who + SEPARATOR + what) > BASE_BUDGET_BYTES &&
    byteLength(who) > BASE_BUDGET_BYTES / 2
      ? truncateBytes(who, BASE_BUDGET_BYTES / 2)
      : who
  const whatPart = truncateBytes(what, BASE_BUDGET_BYTES - byteLength(whoPart + SEPARATOR))
  return finish(whoPart + SEPARATOR + whatPart) ?? 'Unknown'
}

export function sanitiseId(id: string): string {
  const cleaned = clean(id).replaceAll('[', '［').replaceAll(']', '］')
  return finish(truncateBytes(cleaned, ID_BUDGET_BYTES)) ?? 'unknown'
}

/** "<base>[ (n)] [<id>]<ext>" */
export function fileNameFor(base: string, id: string, ext: string, copy = 1): string {
  return `${base}${copy > 1 ? ` (${copy})` : ''} [${id}]${ext}`
}

/** First "<base>[ (n)] [<id>]<ext>" not in `taken`, compared case-insensitively. */
export function pickFreeName(
  base: string,
  id: string,
  ext: string,
  taken: ReadonlySet<string>,
): string {
  for (let copy = 1; ; copy += 1) {
    const candidate = fileNameFor(base, id, ext, copy)
    if (!taken.has(candidate.toLowerCase())) return candidate
  }
}
