// Download job routes and their state machine (ADR 0008).
import { createRoute } from '@hono/zod-openapi'
import {
  CreateJobRequest,
  CreateJobsRequest,
  CreateJobsResponse,
  Job,
  JobIdParam,
  JobsResponse,
} from '../../../shared/schemas/index.ts'
import type { AppDependencies } from '../app.ts'
import { createRouter, errorResponses, json } from '../router.ts'

const tags = ['Jobs']

// biome-ignore lint/nursery/useExplicitType: hc needs the inferred route type (ADR 0015)
export function jobRoutes({ jobs, library }: Pick<AppDependencies, 'jobs' | 'library'>) {
  return createRouter()
    .openapi(
      createRoute({
        method: 'get',
        path: '/jobs',
        tags,
        summary: 'List jobs',
        description: 'Polled by the client (ADR 0003). Returns all jobs, oldest first.',
        responses: {
          200: { description: 'All jobs and the slot usage.', content: json(JobsResponse) },
        },
      }),
      (c) => c.json({ ...jobs.list(), libraryRev: library.rev }, 200),
    )
    .openapi(
      createRoute({
        method: 'post',
        path: '/jobs',
        tags,
        summary: 'Queue a download',
        description:
          "`customName` and `folder` are checked at once; a named folder is stored sanitised, unless it names a folder on disk exactly, and created at finalise when missing; an existing folder that differs only by letter case is used instead. Playlist, live and unreadable URLs are detected by the job's probe and end as `failed`, not as request errors.",
        request: { body: { content: json(CreateJobRequest), required: true } },
        responses: {
          201: { description: 'The new job, `queued`.', content: json(Job) },
          ...errorResponses('invalid_request', 'invalid_url', 'invalid_name'),
        },
      }),
      async (c) => c.json(await jobs.create(c.req.valid('json')), 201),
    )
    .openapi(
      createRoute({
        method: 'post',
        path: '/jobs/batch',
        tags,
        summary: "Queue a playlist's picked videos",
        description:
          'Every item is validated as for `POST /api/jobs` before any job is created, so the batch is all or none; an error message names the item (e.g. "Video 3: ..."). The body may be up to 512 KiB (ADR 0010).',
        request: { body: { content: json(CreateJobsRequest), required: true } },
        responses: {
          201: { description: 'The new jobs.', content: json(CreateJobsResponse) },
          ...errorResponses('invalid_request', 'invalid_url', 'invalid_name'),
        },
      }),
      async (c) => {
        const created = await jobs.createMany(c.req.valid('json'))
        c.set('logResult', `${created.length} queued`)
        return c.json({ jobs: created }, 201)
      },
    )
    .openapi(
      createRoute({
        method: 'post',
        path: '/jobs/{id}/cancel',
        tags,
        summary: 'Cancel a job',
        description:
          'A `queued` job is removed. A `probing`, `downloading` or `processing` job moves to `cancelling`. While finalising, or in any other state, the cancel is refused.',
        request: { params: JobIdParam },
        responses: {
          202: { description: 'The job, now `cancelling`.', content: json(Job) },
          204: { description: 'The queued job was removed.' },
          ...errorResponses('not_found', 'conflict'),
        },
      }),
      (c) => {
        const job = jobs.cancel(c.req.valid('param').id)
        return job ? c.json(job, 202) : c.body(null, 204)
      },
    )
    .openapi(
      createRoute({
        method: 'post',
        path: '/jobs/{id}/retry',
        tags,
        summary: 'Retry a failed or interrupted job',
        description:
          'The job goes back to `queued` with `videoId`, `name`, `fileName`, `sourceUrl`, `progress`, `error` and `finishedAt` cleared, and `folder` too when `folderFromUploader` is set (the new probe picks it again). Other states are a conflict.',
        request: { params: JobIdParam },
        responses: {
          200: { description: 'The job, `queued` again.', content: json(Job) },
          ...errorResponses('not_found', 'conflict'),
        },
      }),
      (c) => c.json(jobs.retry(c.req.valid('param').id), 200),
    )
    .openapi(
      createRoute({
        method: 'delete',
        path: '/jobs/{id}',
        tags,
        summary: 'Dismiss a failed or interrupted job',
        request: { params: JobIdParam },
        responses: {
          204: { description: 'Dismissed.' },
          ...errorResponses('not_found', 'conflict'),
        },
      }),
      (c) => {
        jobs.dismiss(c.req.valid('param').id)
        return c.body(null, 204)
      },
    )
}
