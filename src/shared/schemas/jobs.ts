// Download jobs (ADR 0009); the state machine is in docs/design/api.md.
import { z } from '@hono/zod-openapi'
import { MAX_BATCH_JOBS } from '../constants.ts'

export const JobState = z
  .enum([
    'queued',
    'probing',
    'downloading',
    'processing',
    'cancelling',
    'done',
    'skipped',
    'failed',
    'interrupted',
  ])
  .openapi('JobState', {
    description:
      '`skipped`: the video is already in the library; nothing downloaded or kept (ADR 0007).',
  })
export type JobState = z.infer<typeof JobState>

export const JobProgress = z
  .object({
    percent: z.number().nullable().openapi({
      description: '0-100 overall; null when the size is unknown (indeterminate bar).',
    }),
    downloadedBytes: z.number(),
    totalBytes: z.number().nullable(),
    speedBps: z.number().nullable().openapi({ description: 'Current part.' }),
    etaSec: z.number().nullable().openapi({ description: 'Current part.' }),
    part: z
      .object({ index: z.number(), count: z.number() })
      .nullable()
      .openapi({ description: '1-based; null for single-format downloads.' }),
    postprocessor: z
      .string()
      .nullable()
      .openapi({ description: 'e.g. "Merger", "EmbedThumbnail"; set while processing.' }),
  })
  .openapi('JobProgress')
export type JobProgress = z.infer<typeof JobProgress>

export const Job = z
  .object({
    id: z.string().openapi({ description: 'UUID.' }),
    url: z.string().openapi({ description: 'As submitted.' }),
    customName: z.string().nullable().openapi({ description: 'As submitted, unsanitised.' }),
    playlistTitle: z
      .string()
      .nullable()
      .openapi({ description: 'Set for jobs created from a playlist (`POST /api/jobs/batch`).' }),
    videoId: z.string().nullable().openapi({ description: 'Set after the probe.' }),
    name: z.string().nullable().openapi({
      description:
        'Intended name without extension, e.g. "Blender - Sintel [eRsGyueVLvQ]"; set after the probe.',
    }),
    fileName: z.string().nullable().openapi({
      description:
        'Final name in the download folder, set after finalise; may carry " (n)" (ADR 0007). When skipped: the existing file.',
    }),
    sourceUrl: z.string().nullable().openapi({ description: "The probe's `webpage_url`." }),
    state: JobState,
    progress: JobProgress.nullable().openapi({ description: '`downloading` / `processing` only.' }),
    error: z.string().nullable().openapi({ description: '`failed` / `interrupted` only.' }),
    createdAt: z.string(),
    updatedAt: z.string(),
    finishedAt: z.string().nullable().openapi({ description: '`done` / `skipped` / `failed`.' }),
    folder: z.string().nullable().openapi({
      description:
        "Target folder; null is the download root. Set after the probe when `folderFromUploader`. When skipped: the existing file's folder (ADR 0015).",
    }),
    folderFromUploader: z.boolean().openapi({
      description:
        "True when the request left the folder to the job's probe (the uploader's folder).",
    }),
  })
  .openapi('Job')
export type Job = z.infer<typeof Job>

export const JobsResponse = z
  .object({
    jobs: z.array(Job).openapi({ description: 'Oldest first.' }),
    slots: z.object({ used: z.number(), max: z.number() }),
    libraryRev: z.number().openapi({
      description: 'Bumped whenever the library index or its folders change (ADR 0010, 0015).',
    }),
  })
  .openapi('JobsResponse')

const JOB_ITEM_ERROR = 'Expected a URL, an optional name and folder.'
export type JobsResponse = z.infer<typeof JobsResponse>

export const CreateJobRequest = z
  .object(
    {
      url: z.string({ error: '"url" must be text.' }),
      customName: z.string({ error: '"customName" must be text.' }).optional().openapi({
        description: 'Sent only when the user changed the suggestion (ADR 0007).',
      }),
      folder: z.string({ error: '"folder" must be text or null.' }).nullable().optional().openapi({
        description:
          "Omitted: the uploader's folder, picked by the job's probe; null: the download root (ADR 0015).",
      }),
    },
    { error: JOB_ITEM_ERROR },
  )
  .openapi('CreateJobRequest')

const BATCH_SIZE_ERROR = `Send between 1 and ${MAX_BATCH_JOBS} videos.`
export type CreateJobRequest = z.infer<typeof CreateJobRequest>

export const CreateJobsRequest = z
  .object(
    {
      playlistTitle: z.string({ error: '"playlistTitle" must be text.' }).optional().openapi({
        description: 'Stored on every job as `playlistTitle`, trimmed and cut to 300 characters.',
      }),
      jobs: z
        .array(CreateJobRequest, { error: BATCH_SIZE_ERROR })
        .min(1, BATCH_SIZE_ERROR)
        .max(MAX_BATCH_JOBS, BATCH_SIZE_ERROR)
        .openapi({ description: 'In the order they should queue.' }),
    },
    { error: 'Expected a JSON object.' },
  )
  .openapi('CreateJobsRequest')
export type CreateJobsRequest = z.infer<typeof CreateJobsRequest>

export const CreateJobsResponse = z
  .object({ jobs: z.array(Job).openapi({ description: 'In request order, all `queued`.' }) })
  .openapi('CreateJobsResponse')
export type CreateJobsResponse = z.infer<typeof CreateJobsResponse>

export const JobIdParam = z.object({
  id: z.string().openapi({ param: { name: 'id', in: 'path' }, description: 'The job id.' }),
})
