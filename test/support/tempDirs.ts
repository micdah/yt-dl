import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export interface TempDirs {
  root: string
  downloads: string
  config: string
  incomplete: string
  thumbs: string
  logs: string
  cleanup(): Promise<void>
}

/** A throwaway downloads/config layout matching the container's (ADR 0004). */
export async function createTempDirs(): Promise<TempDirs> {
  const root = await mkdtemp(join(tmpdir(), 'yt-dl-test-'))
  const dirs = {
    root,
    downloads: join(root, 'downloads'),
    config: join(root, 'config'),
    incomplete: join(root, 'downloads', '.incomplete'),
    thumbs: join(root, 'config', 'thumbs'),
    logs: join(root, 'config', 'logs'),
  }
  await mkdir(dirs.incomplete, { recursive: true })
  await mkdir(dirs.thumbs, { recursive: true })
  await mkdir(join(dirs.config, 'tmp'), { recursive: true })
  await mkdir(dirs.logs, { recursive: true })
  return { ...dirs, cleanup: () => rm(root, { recursive: true, force: true }) }
}
