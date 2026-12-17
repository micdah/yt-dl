// URL preview before downloading (ADR 0007).
import { z } from '@hono/zod-openapi'
import { FileRef } from './library.ts'

export const ProbeRequest = z
  .object({ url: z.string({ error: '"url" must be text.' }) }, { error: 'Expected a JSON object.' })
  .openapi('ProbeRequest')

const naming = {
  suggestedName: z.string().openapi({
    description: 'Inferred base name without " [id]" and extension (ADR 0006).',
  }),
  suffix: z.string().openapi({ description: '" [<id>].mp4" as displayed next to the name field.' }),
  suggestedFolder: z.string().nullable().openapi({
    description:
      "The uploader's folder, sanitised as the server would; null without an uploader (ADR 0009).",
  }),
  existingFile: FileRef.nullable().openapi({
    description: 'The library file that already holds this video, in any folder (ADR 0009).',
  }),
}

const thumbnailUrl = z.string().nullable().openapi({
  description: "The site's own thumbnail URL (yt-dlp `thumbnail`), loaded by the browser directly.",
})
export type ProbeRequest = z.infer<typeof ProbeRequest>

export const VideoProbe = z
  .object({
    kind: z.literal('video'),
    videoId: z.string(),
    title: z.string().nullable(),
    uploader: z.string().nullable().openapi({ description: 'Uploader, else channel.' }),
    durationSec: z.number().nullable(),
    thumbnailUrl,
    ...naming,
  })
  .openapi('VideoProbe')
export type VideoProbe = z.infer<typeof VideoProbe>

export const PlaylistEntry = z
  .object({
    videoId: z.string(),
    url: z.string().openapi({ description: "The video's own URL, used to create its job." }),
    title: z.string().nullable(),
    uploader: z
      .string()
      .nullable()
      .openapi({ description: "The entry's uploader or channel, else the playlist's." }),
    durationSec: z.number().nullable(),
    thumbnailUrl,
    ...naming,
    unavailable: z.string().nullable().openapi({
      description:
        'Why it can\'t be downloaded, e.g. "Members only", or "Age-restricted" after a download failed for want of sign-in (ADR 0007); null when it can.',
    }),
  })
  .openapi('PlaylistEntry')
export type PlaylistEntry = z.infer<typeof PlaylistEntry>

export const PlaylistProbe = z
  .object({
    kind: z.literal('playlist'),
    playlistId: z.string(),
    title: z.string().nullable(),
    uploader: z.string().nullable().openapi({ description: 'Uploader, else channel.' }),
    linkable: z
      .boolean()
      .openapi({ description: 'A YouTube playlist a folder can be linked to (ADR 0013).' }),
    suggestedFolder: z.string().nullable().openapi({
      description:
        'For the whole batch: the folder linked to this playlist, else a new one named after it, linked when `linkable` (ADR 0013).',
    }),
    entries: z.array(PlaylistEntry).openapi({
      description:
        'In playlist order, without duplicates or nested lists. Private, deleted, live and upcoming videos are left out.',
    }),
  })
  .openapi('PlaylistProbe')
export type PlaylistProbe = z.infer<typeof PlaylistProbe>

export const ProbeResponse = z
  .discriminatedUnion('kind', [VideoProbe, PlaylistProbe])
  .openapi('ProbeResponse')
export type ProbeResponse = z.infer<typeof ProbeResponse>
