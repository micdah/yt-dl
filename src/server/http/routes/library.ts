// Library files: listing, media streaming, rename, move and delete (ADR 0010, 0011, 0015).
import { createRoute, z } from '@hono/zod-openapi'
import type { FileRef } from '../../../shared/schemas/index.ts'
import {
  FileNameParam,
  FileQuery,
  FolderQuery,
  LibraryFile,
  LibraryResponse,
  MoveRequest,
  RenameRequest,
} from '../../../shared/schemas/index.ts'
import { AppError } from '../../errors.ts'
import type { AppDependencies } from '../app.ts'
import { createRouter, errorResponses, json } from '../router.ts'
import { sendFile } from '../sendFile.ts'

const tags = ['Library']
const binary = { schema: z.string().openapi({ format: 'binary' }) }

/** The file a route names: `{name}`, in the folder given by `?folder=` or the root. */
const fileRef = (params: { name: string }, query: { folder?: string }): FileRef => ({
  folder: query.folder ?? null,
  name: params.name,
})

// biome-ignore lint/nursery/useExplicitType: hc needs the inferred route type (ADR 0018)
export function libraryRoutes({ library }: Pick<AppDependencies, 'library'>) {
  return createRouter()
    .openapi(
      createRoute({
        method: 'get',
        path: '/library',
        tags,
        summary: 'List library files',
        description:
          'Rescans the download directory and its folders (joining a rescan that started after the latest mutation, ADR 0010). The rescan also queues background probes for files without media details; their results bump `libraryRev` at most every 2 s while probing runs, and once more when it finishes. A rescan that changes nothing does not bump it.',
        responses: { 200: { description: 'Every file.', content: json(LibraryResponse) } },
      }),
      async (c) => c.json(await library.list(), 200),
    )
    .openapi(
      createRoute({
        method: 'get',
        path: '/library/{name}/thumbnail',
        tags,
        summary: "A file's thumbnail",
        description:
          'Thumbnails always come from the media file itself (embedded cover, else a video frame), never from an outside site. One is generated on the first request, stored as a JPEG in /config/thumbs/ and recorded in the index, so later requests serve that JPEG without reading the media file. Cached as `private, max-age=31536000, immutable`; the URL changes when the file changes. `404` when the file is missing or no thumbnail can be made (audio without cover, unreadable file); the client then shows a placeholder.',
        request: { params: FileNameParam, query: FolderQuery },
        responses: {
          200: { description: 'A JPEG.', content: { 'image/jpeg': binary } },
          ...errorResponses('invalid_request', 'not_found'),
        },
      }),
      async (c) => {
        const path = await library.thumbnail(fileRef(c.req.valid('param'), c.req.valid('query')))
        if (!path) throw new AppError('not_found', 'No thumbnail.')
        return sendFile(path, {
          cacheControl: 'private, max-age=31536000, immutable',
          head: c.req.method === 'HEAD',
        })
      },
    )
    .openapi(
      createRoute({
        method: 'get',
        path: '/library/{name}/file',
        tags,
        summary: 'Stream or download a file',
        description:
          'Streams the file with `Accept-Ranges: bytes`, honouring a single `bytes=` range (`206`). An unsatisfiable range is `416`; another unit or several ranges are ignored and the whole file is sent. `HEAD` returns the same headers without a body. The `Content-Type` comes from the extension. `?download=1` adds `Content-Disposition: attachment; filename="<ASCII fallback>"; filename*=UTF-8\'\'<name>` (RFC 8187). Never compressed.',
        request: { params: FileNameParam, query: FileQuery },
        responses: {
          200: {
            description: 'The whole file.',
            content: { 'video/*': binary, 'audio/*': binary },
          },
          206: {
            description: 'The requested range.',
            content: { 'video/*': binary, 'audio/*': binary },
          },
          416: { description: 'Range not satisfiable; `Content-Range: bytes */<size>`.' },
          ...errorResponses('invalid_request', 'not_found'),
        },
      }),
      async (c) => {
        const query = c.req.valid('query')
        const ref = fileRef(c.req.valid('param'), query)
        const path = await library.filePath(ref)
        if (!path) throw new AppError('not_found', 'File not found.')
        return sendFile(path, {
          rangeHeader: c.req.header('range'),
          downloadAs: query.download === '1' ? ref.name : undefined,
          head: c.req.method === 'HEAD',
        })
      },
    )
    .openapi(
      createRoute({
        method: 'patch',
        path: '/library/{name}',
        tags,
        summary: 'Rename a file',
        description:
          'Renames to `sanitise(baseName) + suffix` (the suffix is protected, ADR 0010), in the same folder. A conflict means another file in that folder has that name (case-insensitive).',
        request: {
          params: FileNameParam,
          query: FolderQuery,
          body: { content: json(RenameRequest), required: true },
        },
        responses: {
          200: { description: 'The renamed file.', content: json(LibraryFile) },
          ...errorResponses('invalid_request', 'invalid_name', 'not_found', 'conflict'),
        },
      }),
      async (c) => {
        const ref = fileRef(c.req.valid('param'), c.req.valid('query'))
        return c.json(await library.rename(ref, c.req.valid('json').baseName), 200)
      },
    )
    .openapi(
      createRoute({
        method: 'post',
        path: '/library/{name}/move',
        tags,
        summary: 'Move a file to another folder',
        description:
          'Keeps the index row (media details) and thumbnail (ADR 0015). A target that matches an existing folder by letter case only uses that folder; moving to the current folder changes nothing. A conflict means the target already holds a file with that name (case-insensitive), or a non-folder entry holds the folder name.',
        request: {
          params: FileNameParam,
          query: FolderQuery,
          body: { content: json(MoveRequest), required: true },
        },
        responses: {
          200: { description: 'The moved file.', content: json(LibraryFile) },
          ...errorResponses('invalid_request', 'invalid_name', 'not_found', 'conflict'),
        },
      }),
      async (c) => {
        const ref = fileRef(c.req.valid('param'), c.req.valid('query'))
        return c.json(await library.move(ref, c.req.valid('json').folder), 200)
      },
    )
    .openapi(
      createRoute({
        method: 'delete',
        path: '/library/{name}',
        tags,
        summary: 'Delete a file',
        description: 'Deletes the file, its index row and its thumbnail.',
        request: { params: FileNameParam, query: FolderQuery },
        responses: {
          204: { description: 'Deleted.' },
          ...errorResponses('invalid_request', 'not_found'),
        },
      }),
      async (c) => {
        await library.delete(fileRef(c.req.valid('param'), c.req.valid('query')))
        return c.body(null, 204)
      },
    )
}
