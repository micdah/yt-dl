// Library folders (ADR 0009) and playlist-linked folders (ADR 0013).
import { z } from '@hono/zod-openapi'
import { PlaylistEntry } from './probe.ts'

export const LibraryFolder = z
  .object({
    name: z.string(),
    empty: z
      .boolean()
      .openapi({ description: 'Nothing at all in the directory on disk, so it can be deleted.' }),
  })
  .openapi('LibraryFolder')
export type LibraryFolder = z.infer<typeof LibraryFolder>

export const FoldersResponse = z
  .object({
    folders: z.array(LibraryFolder).openapi({ description: 'Unsorted; the client sorts by name.' }),
  })
  .openapi('FoldersResponse')
export type FoldersResponse = z.infer<typeof FoldersResponse>

export const FolderRequest = z
  .object(
    { name: z.string({ error: '"name" must be text.' }) },
    { error: 'Expected a JSON object.' },
  )
  .openapi('FolderRequest')
export type FolderRequest = z.infer<typeof FolderRequest>

export const CheckFolderResponse = z
  .object({
    playlistId: z.string(),
    title: z.string().nullable(),
    uploader: z.string().nullable().openapi({ description: 'Uploader, else channel.' }),
    entries: z.array(PlaylistEntry).openapi({
      description:
        'The new videos: available, not in the library (any folder) and without an unfinished job. In playlist order and not capped at one batch.',
    }),
    inLibrary: z.number().openapi({ description: 'Videos already in the library, in any folder.' }),
    pending: z
      .number()
      .openapi({ description: "Videos left out because their job hasn't finished yet." }),
    unavailable: z.number().openapi({
      description:
        "Videos that can't be downloaded: members-only, Premium, or needing sign-in after a failed download (ADR 0007).",
    }),
  })
  .openapi('CheckFolderResponse', {
    description:
      'The new videos of the playlist a folder is linked to (ADR 0013). A preview: nothing is queued; picks are queued with `POST /api/jobs/batch`.',
  })
export type CheckFolderResponse = z.infer<typeof CheckFolderResponse>

export const FolderParam = z.object({
  folder: z.string().openapi({
    param: { name: 'folder', in: 'path' },
    description: 'The folder name, URL-encoded with `encodeURIComponent`.',
  }),
})
