import { useCallback, useEffect, useRef, useState } from 'react'
import type { CheckFolderResponse } from '../../shared/schemas/index.ts'
import { useApi } from '../data/context.tsx'

/** Checks run at once; the rest wait. Checks take no job slot (ADR 0007), so this keeps yt-dlp calm. */
export const CHECK_CONCURRENCY = 2

export type FolderCheck =
  | { status: 'waiting' }
  | { status: 'checking' }
  | { status: 'done'; result: CheckFolderResponse }
  | { status: 'failed'; message: string }

export interface FolderChecks {
  checks: ReadonlyMap<string, FolderCheck>
  retry: (folder: string) => void
}

/** Checks each playlist-linked folder once, in order, a few at a time (ADR 0013). */
export function useFolderChecks(folders: readonly string[]): FolderChecks {
  const api = useApi()
  const [checks, setChecks] = useState<ReadonlyMap<string, FolderCheck>>(
    () => new Map(folders.map((folder) => [folder, { status: 'waiting' }])),
  )
  // Refs outlive StrictMode's second effect run, so no folder is checked twice.
  const queue = useRef<string[] | null>(null)
  const running = useRef(0)
  const alive = useRef(false)

  const set = useCallback((folder: string, check: FolderCheck): void => {
    setChecks((current) => new Map(current).set(folder, check))
  }, [])

  const pump = useCallback((): void => {
    const waiting = queue.current ?? []
    while (alive.current && running.current < CHECK_CONCURRENCY && waiting.length > 0) {
      const folder = waiting.shift() as string
      running.current += 1
      set(folder, { status: 'checking' })
      api
        .checkFolder(folder)
        .then(
          (result) => set(folder, { status: 'done', result }),
          (error: Error) => set(folder, { status: 'failed', message: error.message }),
        )
        .finally(() => {
          running.current -= 1
          pump()
        })
    }
  }, [api, set])

  useEffect(() => {
    queue.current ??= [...folders]
    alive.current = true
    pump()
    return (): void => {
      alive.current = false
    }
  }, [folders, pump])

  const retry = useCallback(
    (folder: string): void => {
      set(folder, { status: 'waiting' })
      queue.current?.push(folder)
      pump()
    },
    [pump, set],
  )

  return { checks, retry }
}
