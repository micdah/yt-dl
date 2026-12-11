import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname } from 'node:path'
import { Readable } from 'node:stream'

const CONTENT_TYPES: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/x-m4v',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.avi': 'video/x-msvideo',
  '.flv': 'video/x-flv',
  '.3gp': 'video/3gpp',
  '.ts': 'video/mp2t',
  '.mpg': 'video/mpeg',
  '.mpeg': 'video/mpeg',
  '.wmv': 'video/x-ms-wmv',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.opus': 'audio/ogg',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.aac': 'audio/aac',
  '.jpg': 'image/jpeg',
}

/**
 * Parses a single `bytes=` range. Null means "send the whole file": no header, another unit, or
 * several ranges (RFC 9110 lets a server ignore those). 'invalid' means unsatisfiable (416).
 */
export function parseRange(
  header: string | null | undefined,
  size: number,
): { start: number; end: number } | null | 'invalid' {
  const match = header ? /^bytes=(\d*)-(\d*)$/.exec(header.trim()) : null
  if (!match) return null
  if (match[1] === '' && match[2] === '') return 'invalid'
  let start: number
  let end: number
  if (match[1] === '') {
    const suffix = Number(match[2])
    start = Math.max(0, size - suffix)
    end = size - 1
  } else {
    start = Number(match[1])
    end = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1)
  }
  return start > end || start >= size ? 'invalid' : { start, end }
}

export interface SendFileOptions {
  rangeHeader?: string | null
  /** File name for `Content-Disposition: attachment`; omitted for inline playback. */
  downloadAs?: string
  cacheControl?: string
  /** HEAD request: same headers, no body (and no file handle left open). */
  head?: boolean
}

/** RFC 8187 encoding: encodeURIComponent leaves ' ( ) * unescaped, which attr-char forbids. */
function encodeAttrValue(value: string): string {
  return encodeURIComponent(value).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  )
}

function contentDisposition(name: string): string {
  const asciiFallback = name.replace(/[^\x20-\x7e]|["\\]/g, '_')
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeAttrValue(name)}`
}

/** Streams a file with HTTP range support (ADR 0009). */
export async function sendFile(path: string, options: SendFileOptions = {}): Promise<Response> {
  const { size } = await stat(path)
  const headers = new Headers({
    'Content-Type': CONTENT_TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream',
    'Accept-Ranges': 'bytes',
  })
  if (options.cacheControl) headers.set('Cache-Control', options.cacheControl)
  if (options.downloadAs) {
    headers.set('Content-Disposition', contentDisposition(options.downloadAs))
  }

  const range = parseRange(options.rangeHeader, size)
  if (range === 'invalid') {
    headers.set('Content-Range', `bytes */${size}`)
    return new Response(null, { status: 416, headers })
  }
  const { start, end } = range ?? { start: 0, end: size - 1 }
  headers.set('Content-Length', String(size === 0 ? 0 : end - start + 1))
  if (range) headers.set('Content-Range', `bytes ${start}-${end}/${size}`)
  const body =
    size === 0 || options.head
      ? null
      : (Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream<Uint8Array>)
  return new Response(body, { status: range ? 206 : 200, headers })
}
