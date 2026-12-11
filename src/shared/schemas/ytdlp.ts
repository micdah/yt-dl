// yt-dlp version and updates (ADR 0005).
import { z } from '@hono/zod-openapi'

export const YtdlpStatus = z
  .object({
    version: z.string().openapi({
      description: '`yt-dlp --version` of the working copy in /config/bin (ADR 0005).',
    }),
    latestVersion: z.string().nullable().openapi({
      description: 'Newest release on GitHub; null until checked, or when the check failed.',
    }),
    updateAvailable: z.boolean().nullable().openapi({
      description: '`latestVersion` is newer than `version`; null when `latestVersion` is null.',
    }),
    updating: z.boolean(),
    lastUpdate: z
      .object({
        at: z.string(),
        fromVersion: z.string(),
        toVersion: z.string().nullable().openapi({ description: 'null when the update failed.' }),
        error: z.string().nullable(),
      })
      .nullable()
      .openapi({
        description: 'Stored in SQLite, so it survives restarts; null until the first attempt.',
      }),
  })
  .openapi('YtdlpStatus')
export type YtdlpStatus = z.infer<typeof YtdlpStatus>
