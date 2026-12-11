// API constants used at runtime by both sides; types come from ./schemas/index.ts (ADR 0018).
import type { JobState } from './schemas/index.ts'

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
