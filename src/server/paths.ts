// Path safety for every file endpoint (ADR 0010).
import { lstat } from 'node:fs/promises'
import { dirname, extname, join, resolve } from 'node:path'
import { MEDIA_EXTENSIONS } from './naming.ts'

/** A plain, visible file or folder name with no path parts. */
export function isSafeFileName(name: string): boolean {
  return (
    name.length > 0 &&
    !name.includes('/') &&
    !name.includes('\\') &&
    !name.includes('\0') &&
    !name.startsWith('.')
  )
}

/** Absolute path of a library folder, or null unless it is a real directory directly in `dir`. */
export async function resolveLibraryFolder(dir: string, folder: string): Promise<string | null> {
  if (!isSafeFileName(folder)) return null
  const path = join(dir, folder)
  if (dirname(resolve(path)) !== resolve(dir)) return null
  try {
    const stats = await lstat(path)
    return stats.isDirectory() ? path : null
  } catch {
    return null
  }
}

/**
 * Absolute path of a library media file, or null unless it is a regular file directly in `dir`
 * (folder null) or directly in one of its folders.
 */
export async function resolveLibraryFile(
  dir: string,
  folder: string | null,
  name: string,
): Promise<string | null> {
  if (!isSafeFileName(name) || !MEDIA_EXTENSIONS.has(extname(name).toLowerCase())) return null
  const parent = folder === null ? dir : await resolveLibraryFolder(dir, folder)
  if (!parent) return null
  const path = join(parent, name)
  if (dirname(resolve(path)) !== resolve(parent)) return null
  try {
    const stats = await lstat(path)
    return stats.isFile() ? path : null
  } catch {
    return null
  }
}
