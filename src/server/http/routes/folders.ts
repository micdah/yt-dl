// Library folders (ADR 0009) and playlist-linked folders (ADR 0013).
import { createRoute } from '@hono/zod-openapi'
import {
  CheckFolderResponse,
  FolderParam,
  FolderRequest,
  FoldersResponse,
  LibraryFolder,
} from '../../../shared/schemas/index.ts'
import type { AppDependencies } from '../app.ts'
import { createRouter, errorResponses, json } from '../router.ts'

const tags = ['Folders']

// biome-ignore lint/nursery/useExplicitType: hc needs the inferred route type (ADR 0015)
export function folderRoutes({ library, jobs }: Pick<AppDependencies, 'library' | 'jobs'>) {
  return createRouter()
    .openapi(
      createRoute({
        method: 'get',
        path: '/folders',
        tags,
        summary: 'List folders',
        description:
          'Every folder, empty ones included. Hidden directories, symlinks and anything nested deeper are not folders.',
        responses: { 200: { description: 'Every folder.', content: json(FoldersResponse) } },
      }),
      async (c) => c.json({ folders: await library.folders() }, 200),
    )
    .openapi(
      createRoute({
        method: 'post',
        path: '/folders',
        tags,
        summary: 'Create an empty folder',
        description:
          "A conflict means any entry already has that name, or another folder is already linked to the name's playlist.",
        request: { body: { content: json(FolderRequest), required: true } },
        responses: {
          201: { description: 'The new folder.', content: json(LibraryFolder) },
          ...errorResponses('invalid_request', 'invalid_name', 'conflict'),
        },
      }),
      async (c) => c.json(await library.createFolder(c.req.valid('json').name), 201),
    )
    .openapi(
      createRoute({
        method: 'patch',
        path: '/folders/{folder}',
        tags,
        summary: 'Rename a folder',
        description:
          "The files inside keep their names, index rows and thumbnails. A case-only rename works. A conflict means another entry has that name (folders are never merged), or another folder is already linked to the new name's playlist.",
        request: { params: FolderParam, body: { content: json(FolderRequest), required: true } },
        responses: {
          200: { description: 'The renamed folder.', content: json(LibraryFolder) },
          ...errorResponses('invalid_request', 'invalid_name', 'not_found', 'conflict'),
        },
      }),
      async (c) =>
        c.json(
          await library.renameFolder(c.req.valid('param').folder, c.req.valid('json').name),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: 'post',
        path: '/folders/{folder}/check',
        tags,
        summary: 'Check a playlist-linked folder for new videos',
        description:
          "Probes the playlist and lists its new videos: the entries that are available, not in the library (any folder) and without an unfinished job (ADR 0013). Queues nothing; the picked videos are queued with `POST /api/jobs/batch`. Takes no job slot (ADR 0007). `invalid_request` when the folder isn't linked. A check already running for the folder is joined.",
        request: { params: FolderParam },
        responses: {
          200: { description: 'The new videos.', content: json(CheckFolderResponse) },
          ...errorResponses('invalid_request', 'not_found', 'probe_failed'),
        },
      }),
      async (c) => {
        const result = await jobs.checkPlaylistFolder(c.req.valid('param').folder)
        c.set('logResult', `${result.entries.length} new`)
        return c.json(result, 200)
      },
    )
    .openapi(
      createRoute({
        method: 'delete',
        path: '/folders/{folder}',
        tags,
        summary: 'Delete an empty folder',
        description:
          'Only when the folder is completely empty on disk; the conflict message says whether media files or other (hidden, non-media) files are in the way.',
        request: { params: FolderParam },
        responses: { 204: { description: 'Deleted.' }, ...errorResponses('not_found', 'conflict') },
      }),
      async (c) => {
        await library.deleteFolder(c.req.valid('param').folder)
        return c.body(null, 204)
      },
    )
}
