// yt-dlp version and updates (ADR 0005).
import { createRoute } from '@hono/zod-openapi'
import { YtdlpStatus } from '../../../shared/schemas/index.ts'
import type { AppDependencies } from '../app.ts'
import { createRouter, errorResponses, json } from '../router.ts'

const tags = ['yt-dlp']

// biome-ignore lint/nursery/useExplicitType: hc needs the inferred route type (ADR 0015)
export function ytdlpRoutes({ ytdlpBinary }: Pick<AppDependencies, 'ytdlpBinary'>) {
  return createRouter()
    .openapi(
      createRoute({
        method: 'get',
        path: '/ytdlp',
        tags,
        summary: 'yt-dlp version and update status',
        description:
          'When the cached latest release is stale (ADR 0005), the server checks GitHub first (10 s timeout); a failed check still answers `200`, with `latestVersion: null`.',
        responses: { 200: { description: 'The status.', content: json(YtdlpStatus) } },
      }),
      async (c) => c.json(await ytdlpBinary.freshStatus(), 200),
    )
    .openapi(
      createRoute({
        method: 'post',
        path: '/ytdlp/update',
        tags,
        summary: 'Update yt-dlp',
        description:
          'Runs `yt-dlp -U` (ADR 0005) and answers when it finishes (60 s timeout). A conflict means an update is already running.',
        responses: {
          200: { description: 'The new status.', content: json(YtdlpStatus) },
          ...errorResponses('conflict'),
        },
      }),
      async (c) => c.json(await ytdlpBinary.update(), 200),
    )
}
