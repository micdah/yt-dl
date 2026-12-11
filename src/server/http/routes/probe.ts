// URL preview before downloading (ADR 0008).
import { createRoute } from '@hono/zod-openapi'
import { ProbeRequest, ProbeResponse, type VideoProbe } from '../../../shared/schemas/index.ts'
import { isHttpUrl } from '../../../shared/url.ts'
import { AppError } from '../../errors.ts'
import {
  defaultFolder,
  inferredBaseName,
  playlistFolder,
  sanitiseId,
  type VideoIdentity,
} from '../../naming.ts'
import { ProbeError } from '../../ytdlp/client.ts'
import type { AppDependencies } from '../app.ts'
import { createRouter, errorResponses, json } from '../router.ts'

// biome-ignore lint/nursery/useExplicitType: hc needs the inferred route type (ADR 0018)
export function probeRoutes({ ytdlp, library }: Pick<AppDependencies, 'ytdlp' | 'library'>) {
  return createRouter().openapi(
    createRoute({
      method: 'post',
      path: '/probe',
      tags: ['Probe'],
      summary: 'Preview a URL',
      description:
        'Reads a video or playlist with yt-dlp and suggests names and folders. Not persisted, takes no job slot (ADR 0008). The client debounces requests, aborts superseded ones, and ignores responses for a URL that is no longer in the field.',
      request: { body: { content: json(ProbeRequest), required: true } },
      responses: {
        200: { description: 'A video or a playlist, by `kind`.', content: json(ProbeResponse) },
        ...errorResponses('invalid_request', 'invalid_url', 'unsupported', 'probe_failed'),
      },
    }),
    async (c) => {
      const url = c.req.valid('json').url.trim()
      if (!isHttpUrl(url))
        throw new AppError('invalid_url', 'Enter a full link starting with https://')
      try {
        const info = await ytdlp.probe(url, c.req.raw.signal)
        const existing = await library.existingByVideoId()
        const naming = (
          videoId: string,
          video: VideoIdentity,
        ): Pick<VideoProbe, 'suggestedName' | 'suffix' | 'suggestedFolder' | 'existingFile'> => {
          const id = sanitiseId(videoId)
          return {
            suggestedName: inferredBaseName(video),
            suffix: ` [${id}].mp4`,
            suggestedFolder: defaultFolder(video),
            existingFile: existing.get(id) ?? null,
          }
        }
        if (info.kind === 'video') {
          c.set('logResult', `video "${info.title}"`)
          return c.json(
            {
              kind: 'video' as const,
              videoId: info.videoId,
              title: info.title,
              uploader: info.uploader ?? info.channel,
              durationSec: info.durationSec,
              thumbnailUrl: info.thumbnailUrl,
              ...naming(info.videoId, { ...info, id: info.videoId }),
            },
            200,
          )
        }
        c.set('logResult', `playlist "${info.title}" with ${info.entries.length} videos`)
        return c.json(
          {
            kind: 'playlist' as const,
            playlistId: info.playlistId,
            title: info.title,
            uploader: info.uploader ?? info.channel,
            linkable: info.linkable,
            suggestedFolder: playlistFolder(
              info,
              (await library.folders()).map((folder) => folder.name),
            ),
            entries: info.entries.map((entry) => ({
              videoId: entry.videoId,
              url: entry.url,
              title: entry.title,
              uploader: entry.uploader ?? entry.channel,
              durationSec: entry.durationSec,
              thumbnailUrl: entry.thumbnailUrl,
              ...naming(entry.videoId, { ...entry, id: entry.videoId }),
              unavailable: entry.unavailable,
            })),
          },
          200,
        )
      } catch (error) {
        if (error instanceof ProbeError) throw new AppError(error.code, error.message)
        throw error
      }
    },
  )
}
