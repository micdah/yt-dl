// Wire types for the HTTP API; see docs/design/api.md.

export type ErrorCode =
  | 'invalid_request'
  | 'invalid_url'
  | 'invalid_name'
  | 'not_found'
  | 'conflict'
  | 'probe_failed'
  | 'unsupported'
  | 'internal'

export interface ErrorResponse {
  error: { code: ErrorCode; message: string }
}

export type JobState =
  | 'queued'
  | 'probing'
  | 'downloading'
  | 'processing'
  | 'cancelling'
  | 'done'
  | 'failed'
  | 'interrupted'

export interface JobProgress {
  percent: number | null
  downloadedBytes: number
  totalBytes: number | null
  speedBps: number | null
  etaSec: number | null
  part: { index: number; count: number } | null
  postprocessor: string | null
}

export interface Job {
  id: string
  url: string
  customName: string | null
  videoId: string | null
  name: string | null
  fileName: string | null
  sourceUrl: string | null
  state: JobState
  progress: JobProgress | null
  error: string | null
  createdAt: string
  updatedAt: string
  finishedAt: string | null
}

export interface JobsResponse {
  jobs: Job[]
  slots: { used: number; max: number }
  libraryRev: number
}

export interface CreateJobRequest {
  url: string
  customName?: string
}

export interface ProbeRequest {
  url: string
}

export interface ProbeResponse {
  videoId: string
  title: string | null
  uploader: string | null
  durationSec: number | null
  thumbnailUrl: string | null
  suggestedName: string
  suffix: string
}

export interface LibraryFile {
  name: string
  baseName: string
  suffix: string
  kind: 'video' | 'audio'
  size: number
  createdAt: string
  durationSec: number | null
  sourceUrl: string | null
  thumbnailUrl: string
}

export interface LibraryResponse {
  files: LibraryFile[]
  libraryRev: number
}

export interface RenameRequest {
  baseName: string
}

export interface YtdlpStatus {
  version: string
  /** Newest release on GitHub; null until checked or when the check failed. */
  latestVersion: string | null
  /** Null when `latestVersion` is unknown. */
  updateAvailable: boolean | null
  updating: boolean
  lastUpdate: {
    at: string
    fromVersion: string
    toVersion: string | null
    error: string | null
  } | null
}

/** States in which a job can still be cancelled (docs/design/api.md). */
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
