import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { ACTIVE_JOB_STATES } from '../../shared/constants.ts'
import type {
  CreateJobRequest,
  CreateJobsRequest,
  FileRef,
  JobsResponse,
  LibraryFile,
  LibraryResponse,
} from '../../shared/schemas/index.ts'
import { ApiError } from './client.ts'
import { useApi } from './context.tsx'

const ACTIVE_POLL_MS = 1_000
const IDLE_POLL_MS = 10_000

export const queryKeys = {
  jobs: ['jobs'] as const,
  library: ['library'] as const,
  folders: ['folders'] as const,
  ytdlp: ['ytdlp'] as const,
}

function hasActiveJobs(data: JobsResponse | undefined): boolean {
  return data?.jobs.some((job) => ACTIVE_JOB_STATES.includes(job.state)) ?? false
}

/** Adaptive polling (ADR 0003); react-query pauses intervals while the tab is hidden. */
export function useJobs() {
  const api = useApi()
  return useQuery({
    queryKey: queryKeys.jobs,
    queryFn: () => api.listJobs(),
    refetchInterval: (query) => (hasActiveJobs(query.state.data) ? ACTIVE_POLL_MS : IDLE_POLL_MS),
  })
}

/**
 * Refetches the library when the polled libraryRev differs from the one it was loaded at
 * (ADR 0003), and the folders whenever the polled libraryRev changes, since they carry none.
 */
export function useLibrarySync() {
  const queryClient = useQueryClient()
  const { data } = useJobs()
  const lastRev = useRef<number | null>(null)

  useEffect(() => {
    if (!data) return
    const library = queryClient.getQueryData<LibraryResponse>(queryKeys.library)
    if (library && library.libraryRev !== data.libraryRev) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.library })
    }
    if (lastRev.current !== null && lastRev.current !== data.libraryRev) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.folders })
    }
    lastRev.current = data.libraryRev
  }, [data, queryClient])
}

export function useLibrary() {
  const api = useApi()
  return useQuery({
    queryKey: queryKeys.library,
    queryFn: () => api.listLibrary(),
    // Each fetch rescans the share; ADR 0003 lists the triggers, and focus isn't one.
    refetchOnWindowFocus: false,
  })
}

/** Every folder, empty ones included; refetched with the library (ADR 0015). */
export function useFolders() {
  const api = useApi()
  return useQuery({
    queryKey: queryKeys.folders,
    queryFn: () => api.listFolders(),
    refetchOnWindowFocus: false,
  })
}

export function useYtdlpStatus() {
  const api = useApi()
  return useQuery({
    queryKey: queryKeys.ytdlp,
    queryFn: () => api.ytdlpStatus(),
    refetchInterval: (query) => (query.state.data?.updating ? 2_000 : false),
  })
}

function useInvalidating<TArgs, TResult>(
  run: (args: TArgs) => Promise<TResult>,
  keys: readonly (readonly string[])[],
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: run,
    onSettled: () =>
      Promise.all(keys.map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
  })
}

export function useCreateJob() {
  const api = useApi()
  return useInvalidating((request: CreateJobRequest) => api.createJob(request), [queryKeys.jobs])
}

export function useCreateJobs() {
  const api = useApi()
  return useInvalidating((request: CreateJobsRequest) => api.createJobs(request), [queryKeys.jobs])
}

export function useJobAction(action: 'cancel' | 'retry' | 'dismiss') {
  const api = useApi()
  const run: (id: string) => Promise<unknown> = {
    cancel: (id: string) => api.cancelJob(id),
    retry: (id: string) => api.retryJob(id),
    dismiss: (id: string) => api.dismissJob(id),
  }[action]
  return useInvalidating(run, [queryKeys.jobs])
}

// File and folder changes can change both lists: a move may create a folder, and counts change.
const LIBRARY_KEYS = [queryKeys.library, queryKeys.folders]

export function useRenameFile() {
  const api = useApi()
  return useInvalidating(
    ({ file, baseName }: { file: FileRef; baseName: string }) => api.renameFile(file, baseName),
    LIBRARY_KEYS,
  )
}

export interface BulkFailure {
  file: LibraryFile
  message: string
}

export interface BulkResult {
  done: number
  failed: BulkFailure[]
}

/** One file at a time through the per-file routes, so each failure keeps its own reason. */
export async function forEachFile(
  files: readonly LibraryFile[],
  action: (file: LibraryFile) => Promise<unknown>,
  onProgress?: (finished: number) => void,
): Promise<BulkResult> {
  const failed: BulkFailure[] = []
  for (const [index, file] of files.entries()) {
    try {
      await action(file)
    } catch (error) {
      failed.push({ file, message: error instanceof Error ? error.message : String(error) })
    }
    onProgress?.(index + 1)
  }
  return { done: files.length - failed.length, failed }
}

interface BulkArgs {
  files: readonly LibraryFile[]
  onProgress?: (finished: number) => void
}

export function useMoveFiles() {
  const api = useApi()
  return useInvalidating(
    ({ files, folder, onProgress }: BulkArgs & { folder: string | null }) =>
      forEachFile(files, (file) => api.moveFile(file, folder), onProgress),
    LIBRARY_KEYS,
  )
}

export function useDeleteFiles() {
  const api = useApi()
  return useInvalidating(
    ({ files, onProgress }: BulkArgs) =>
      forEachFile(files, (file) => api.deleteFile(file), onProgress),
    LIBRARY_KEYS,
  )
}

export function useCreateFolder() {
  const api = useApi()
  return useInvalidating((name: string) => api.createFolder(name), LIBRARY_KEYS)
}

export function useRenameFolder() {
  const api = useApi()
  return useInvalidating(
    ({ folder, name }: { folder: string; name: string }) => api.renameFolder(folder, name),
    LIBRARY_KEYS,
  )
}

export function useDeleteFolder() {
  const api = useApi()
  return useInvalidating((folder: string) => api.deleteFolder(folder), LIBRARY_KEYS)
}

export function useUpdateYtdlp() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => api.updateYtdlp(),
    onSuccess: (status) => queryClient.setQueryData(queryKeys.ytdlp, status),
    // 409 means an update (e.g. the start-up one) is already running: show its progress instead.
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'conflict') {
        void queryClient.invalidateQueries({ queryKey: queryKeys.ytdlp })
      }
    },
  })
}

/** Checks a playlist-linked folder for new videos and queues them (ADR 0016). */
export function useCheckFolder() {
  const api = useApi()
  return useInvalidating((folder: string) => api.checkFolder(folder), [queryKeys.jobs])
}
