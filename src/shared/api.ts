// Wire types for the HTTP API, derived from the schemas in ./schemas/ (ADR 0018).
// Type-only imports keep zod out of the web bundle.
import type { z } from 'zod'
import type * as S from './schemas/index.ts'

export type ErrorCode = z.infer<typeof S.ErrorCode>
export type ErrorResponse = z.infer<typeof S.ErrorResponse>

export type JobState = z.infer<typeof S.JobState>
export type JobProgress = z.infer<typeof S.JobProgress>
export type Job = z.infer<typeof S.Job>
export type JobsResponse = z.infer<typeof S.JobsResponse>
export type CreateJobRequest = z.infer<typeof S.CreateJobRequest>
export type CreateJobsRequest = z.infer<typeof S.CreateJobsRequest>
export type CreateJobsResponse = z.infer<typeof S.CreateJobsResponse>

export type ProbeRequest = z.infer<typeof S.ProbeRequest>
export type VideoProbe = z.infer<typeof S.VideoProbe>
export type PlaylistEntry = z.infer<typeof S.PlaylistEntry>
export type PlaylistProbe = z.infer<typeof S.PlaylistProbe>
export type ProbeResponse = z.infer<typeof S.ProbeResponse>

export type FileRef = z.infer<typeof S.FileRef>
export type LibraryFile = z.infer<typeof S.LibraryFile>
export type MediaDetails = z.infer<typeof S.MediaDetails>
export type VideoDetails = z.infer<typeof S.VideoDetails>
export type AudioDetails = z.infer<typeof S.AudioDetails>
export type LibraryResponse = z.infer<typeof S.LibraryResponse>
export type RenameRequest = z.infer<typeof S.RenameRequest>
export type MoveRequest = z.infer<typeof S.MoveRequest>

export type LibraryFolder = z.infer<typeof S.LibraryFolder>
export type FoldersResponse = z.infer<typeof S.FoldersResponse>
export type FolderRequest = z.infer<typeof S.FolderRequest>
export type CheckFolderResponse = z.infer<typeof S.CheckFolderResponse>

export type YtdlpStatus = z.infer<typeof S.YtdlpStatus>

/** Upper bound on `CreateJobsRequest.jobs` (ADR 0011). */
export const MAX_BATCH_JOBS = 1000

/** States in which a job can still be cancelled. */
export const CANCELLABLE_JOB_STATES: readonly JobState[] = [
  'queued',
  'probing',
  'downloading',
  'processing',
]

export const ACTIVE_JOB_STATES: readonly JobState[] = [
  'queued',
  'probing',
  'downloading',
  'processing',
  'cancelling',
]
