// Library folders (ADR 0009) and playlist-linked folders (ADR 0013).
import { z } from '@hono/zod-openapi'
import { Job } from './jobs.ts'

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
    playlistTitle: z.string().nullable(),
    queued: z.array(Job).openapi({
      description:
        "Jobs created for the playlist's videos that aren't in the library yet, in playlist order; empty when there is nothing new.",
    }),
    pending: z
      .number()
      .openapi({ description: "New videos left out because their job hasn't finished yet." }),
    remaining: z.number().openapi({
      description: 'New videos beyond one batch (`MAX_BATCH_JOBS`), for a later check.',
    }),
  })
  .openapi('CheckFolderResponse', {
    description: 'The outcome of checking a playlist-linked folder for new videos (ADR 0013).',
  })
export type CheckFolderResponse = z.infer<typeof CheckFolderResponse>

export const FolderParam = z.object({
  folder: z.string().openapi({
    param: { name: 'folder', in: 'path' },
    description: 'The folder name, URL-encoded with `encodeURIComponent`.',
  }),
})
