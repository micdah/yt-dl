// Path safety for every file endpoint (ADR 0011).
import { lstat } from 'node:fs/promises'
import { dirname, extname, join, resolve } from 'node:path'
import { MEDIA_EXTENSIONS } from './naming.ts'

/** A plain, visible file name with no path parts. */
export function isSafeFileName(name: string): boolean {
  return (
    name.length > 0 &&
    !name.includes('/') &&
    !name.includes('\\') &&
    !name.includes('\0') &&
    !name.startsWith('.')
  )
}

/** Absolute path of a library media file, or null unless it is a regular file directly in `dir`. */
export async function resolveLibraryFile(dir: string, name: string): Promise<string | null> {
  if (!isSafeFileName(name) || !MEDIA_EXTENSIONS.has(extname(name).toLowerCase())) return null
  const path = join(dir, name)
  if (dirname(resolve(path)) !== resolve(dir)) return null
  try {
    const stats = await lstat(path)
    return stats.isFile() ? path : null
  } catch {
    return null
  }
}
