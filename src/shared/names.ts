// The ` [<id>]` suffix of file names (ADR 0006), shared by server and client.

// Any trailing bracketed tag counts, so rename also protects e.g. ` [1080p]` on files added outside the app.
const ID_SUFFIX = / \[[^[\]]+\]$/

/** Splits a name without extension into its readable part and a trailing ` [<id>]`, if any. */
export function splitIdSuffix(stem: string): { base: string; idSuffix: string } {
  const match = ID_SUFFIX.exec(stem)
  return match
    ? { base: stem.slice(0, match.index), idSuffix: match[0] }
    : { base: stem, idSuffix: '' }
}

/** Splits a file name into its editable base and protected suffix (` [<id>]` plus extension). */
export function splitProtectedSuffix(fileName: string): { baseName: string; suffix: string } {
  const dot = fileName.lastIndexOf('.')
  const ext = dot > 0 ? fileName.slice(dot) : ''
  const { base } = splitIdSuffix(fileName.slice(0, fileName.length - ext.length))
  return { baseName: base, suffix: fileName.slice(base.length) }
}

// Playlist-linked folders (ADR 0013): `<label> [<playlistId>]` on disk, shown as `<label>`.

/** YouTube playlist ids a folder can be linked to; mixes (`RD...`) and private lists are left out. */
const PLAYLIST_ID = /^(?:PL|OL|UU|FL)[A-Za-z0-9_-]{10,}$/
const PLAYLIST_SUFFIX = / \[([A-Za-z0-9_-]+)\]$/

export function isLinkablePlaylistId(id: string): boolean {
  return PLAYLIST_ID.test(id)
}

/** Splits a folder name into the label people see and the playlist it is linked to, if any. */
export function splitPlaylistSuffix(folder: string): { label: string; playlistId: string | null } {
  const match = PLAYLIST_SUFFIX.exec(folder)
  const playlistId = match?.[1]
  if (!match || !playlistId || !isLinkablePlaylistId(playlistId) || match.index === 0) {
    return { label: folder, playlistId: null }
  }
  return { label: folder.slice(0, match.index), playlistId }
}

/** The name a folder is shown by: its on-disk name without a playlist link. */
export function folderLabel(folder: string): string {
  return splitPlaylistSuffix(folder).label
}

export function linkedFolderName(label: string, playlistId: string): string {
  return `${label} [${playlistId}]`
}

export function youtubePlaylistUrl(playlistId: string): string {
  return `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`
}
