export function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
])

export function isYoutubeUrl(value: string): boolean {
  try {
    return YOUTUBE_HOSTS.has(new URL(value).hostname.toLowerCase())
  } catch {
    return false
  }
}

/**
 * The playlist behind a YouTube video link opened from a playlist (`watch?v=...&list=...`), else
 * null. Mixes (`RD...`) are left out: they are generated per viewer and effectively endless.
 */
export function playlistUrlOf(value: string): string | null {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (!YOUTUBE_HOSTS.has(url.hostname.toLowerCase())) return null
  const list = url.searchParams.get('list')
  const isVideo = url.hostname.toLowerCase() === 'youtu.be' || url.searchParams.has('v')
  if (!list || !isVideo || list.startsWith('RD')) return null
  return `https://www.youtube.com/playlist?list=${encodeURIComponent(list)}`
}
