import type { LogEntry } from '../../shared/schemas/index.ts'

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

const dayFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

/** A calendar day ("YYYY-MM-DD", or midnight UTC), shown as that day in every time zone. */
export function formatDay(iso: string): string {
  return dayFormat.format(new Date(iso))
}

export { isHttpUrl } from '../../shared/url.ts'

/** "https://www.youtube.com/watch?v=x" → "youtube.com/watch?v=x" */
export function shortUrl(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/, '')
}

const pad = (value: number, width = 2): string => String(value).padStart(width, '0')

/** A log entry's local time of day, to the millisecond: "14:03:22.418". */
export function formatLogTime(iso: string): string {
  const time = new Date(iso)
  return `${pad(time.getHours())}:${pad(time.getMinutes())}:${pad(time.getSeconds())}.${pad(time.getMilliseconds(), 3)}`
}

const logDayFormat = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

/** The local day a log entry belongs to, for grouping. */
export function logDayKey(iso: string): string {
  const time = new Date(iso)
  return `${time.getFullYear()}-${time.getMonth()}-${time.getDate()}`
}

/** A log day header: "Today · Fri 11 Dec 2026", or "Thu 10 Dec 2026". */
export function formatLogDay(iso: string, now = new Date()): string {
  const label = logDayFormat.format(new Date(iso)).replace(',', '')
  return logDayKey(iso) === logDayKey(now.toISOString()) ? `Today · ${label}` : label
}

/** An entry as plain text, for copying and the downloaded file. */
export function logEntryText(entry: LogEntry): string {
  const area = entry.area ? `${entry.area}${entry.req === undefined ? '' : ` #${entry.req}`}` : ''
  const head = [entry.time, entry.level.toUpperCase().padEnd(5), area.padEnd(10), entry.msg].join(
    ' ',
  )
  const fields = Object.entries(entry.fields).map(
    ([key, value]) => `    ${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`,
  )
  const stack = entry.err?.stack ?? (entry.err ? `${entry.err.type}: ${entry.err.message}` : null)
  const indented = stack?.split('\n').map((line) => `    ${line}`) ?? []
  return [head, ...fields, ...indented].join('\n')
}
