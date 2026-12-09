import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import {
  ACTIVE_JOB_STATES,
  type CreateJobRequest,
  type CreateJobsRequest,
  type JobsResponse,
  type LibraryResponse,
} from '../../shared/api.ts'
import { ApiError } from './client.ts'
import { useApi } from './context.tsx'

const ACTIVE_POLL_MS = 1_000
const IDLE_POLL_MS = 10_000

export const queryKeys = {
  jobs: ['jobs'] as const,
  library: ['library'] as const,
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

/** Refetches the library when the polled libraryRev differs from the one it was loaded at (ADR 0003). */
export function useLibrarySync() {
  const queryClient = useQueryClient()
  const { data } = useJobs()

  useEffect(() => {
    const library = queryClient.getQueryData<LibraryResponse>(queryKeys.library)
    if (data && library && library.libraryRev !== data.libraryRev) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.library })
    }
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

export function useYtdlpStatus() {
  const api = useApi()
  return useQuery({
    queryKey: queryKeys.ytdlp,
    queryFn: () => api.ytdlpStatus(),
    refetchInterval: (query) => (query.state.data?.updating ? 2_000 : false),
  })
}

function useInvalidating<TArgs>(
  run: (args: TArgs) => Promise<unknown>,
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
  const run = {
    cancel: (id: string) => api.cancelJob(id),
    retry: (id: string) => api.retryJob(id),
    dismiss: (id: string) => api.dismissJob(id),
  }[action]
  return useInvalidating(run, [queryKeys.jobs])
}

export function useRenameFile() {
  const api = useApi()
  return useInvalidating(
    ({ name, baseName }: { name: string; baseName: string }) => api.renameFile(name, baseName),
    [queryKeys.library],
  )
}

export function useDeleteFile() {
  const api = useApi()
  return useInvalidating((name: string) => api.deleteFile(name), [queryKeys.library])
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
