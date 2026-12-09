const SIZE_UNITS = ['B', 'kB', 'MB', 'GB', 'TB']

export function formatBytes(bytes: number): string {
  let value = bytes
  let unit = 0
  while (value >= 1000 && unit < SIZE_UNITS.length - 1) {
    value /= 1000
    unit += 1
  }
  const digits = unit === 0 || value >= 100 ? 0 : 1
  return `${value.toFixed(digits)} ${SIZE_UNITS[unit]}`
}

export function formatDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds))
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = String(seconds % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

export function formatDate(iso: string): string {
  return dateFormat.format(new Date(iso))
}

export function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

/** "https://www.youtube.com/watch?v=x" → "youtube.com/watch?v=x" */
export function shortUrl(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/, '')
}

const ID_SUFFIX = / \[[^[\]]+\]$/

/** Splits "Uploader - Title [id]" into the readable part and the dimmed " [id]" part. */
export function splitIdSuffix(name: string): { base: string; idSuffix: string } {
  const match = ID_SUFFIX.exec(name)
  return match
    ? { base: name.slice(0, match.index), idSuffix: match[0] }
    : { base: name, idSuffix: '' }
}
