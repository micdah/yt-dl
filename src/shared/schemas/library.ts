// Library files and their media details (ADR 0010, 0015).
import { z } from '@hono/zod-openapi'

export const FileRef = z
  .object({
    folder: z
      .string()
      .nullable()
      .openapi({ description: 'null for the root of the download folder.' }),
    name: z.string(),
  })
  .openapi('FileRef', { description: 'A library file: its folder and its file name (ADR 0015).' })
export type FileRef = z.infer<typeof FileRef>

export const VideoDetails = z
  .object({
    codec: z.string().openapi({ description: 'ffprobe `codec_name`: av1, vp9, h264, hevc...' }),
    profile: z.string().nullable(),
    width: z.number(),
    height: z.number(),
    aspectRatio: z
      .string()
      .nullable()
      .openapi({ description: 'Display aspect ratio, e.g. "16:9".' }),
    frameRate: z.number().nullable().openapi({ description: 'Average, e.g. 29.97.' }),
    bitRate: z.number().nullable().openapi({ description: 'Bits/s; often missing in mkv/webm.' }),
    bitDepth: z.number().nullable(),
    chroma: z.string().nullable().openapi({ description: 'Chroma subsampling, e.g. "4:2:0".' }),
    hdr: z.enum(['HDR10', 'HLG']).nullable(),
  })
  .openapi('VideoDetails')
export type VideoDetails = z.infer<typeof VideoDetails>

export const AudioDetails = z
  .object({
    codec: z.string().openapi({ description: '"opus", "aac", "mp3"...' }),
    profile: z.string().nullable(),
    channels: z.number().nullable(),
    channelLayout: z.string().nullable().openapi({ description: 'e.g. "stereo", "5.1(side)".' }),
    sampleRate: z.number().nullable().openapi({ description: 'Hz.' }),
    bitRate: z.number().nullable().openapi({ description: 'Bits/s.' }),
    language: z
      .string()
      .nullable()
      .openapi({ description: 'ISO 639 tag; null when untagged ("und").' }),
  })
  .openapi('AudioDetails')
export type AudioDetails = z.infer<typeof AudioDetails>

export const MediaDetails = z
  .object({
    formatName: z
      .string()
      .nullable()
      .openapi({ description: 'ffprobe `format_long_name`, e.g. "QuickTime / MOV".' }),
    bitRate: z.number().nullable().openapi({ description: 'Overall bitrate, bits/s.' }),
    title: z.string().nullable().openapi({ description: 'Tag written by `--embed-metadata`.' }),
    artist: z.string().nullable(),
    date: z
      .string()
      .nullable()
      .openapi({ description: '"YYYY-MM-DD" when the tag is a full date, otherwise the raw tag.' }),
    chapters: z.number(),
    video: VideoDetails.nullable().openapi({
      description: "First video stream that isn't an attached cover.",
    }),
    audio: AudioDetails.nullable().openapi({
      description: 'Default audio stream, else the first.',
    }),
  })
  .openapi('MediaDetails', {
    description:
      "Read from the file with ffprobe (ADR 0010). Fields ffprobe doesn't report are null.",
  })
export type MediaDetails = z.infer<typeof MediaDetails>

export const LibraryFile = z
  .object({
    folder: z.string().nullable().openapi({ description: 'null for the download root.' }),
    name: z.string().openapi({ description: 'Full file name, unique within its folder.' }),
    baseName: z.string().openapi({
      description: 'Editable part: the name minus a trailing " [<id>]" and the extension.',
    }),
    suffix: z
      .string()
      .openapi({ description: 'Protected part, e.g. " [aqz-KE-bpKQ].mp4" or ".mkv".' }),
    kind: z.enum(['video', 'audio']).openapi({ description: 'From the extension.' }),
    size: z.number().openapi({ description: 'Bytes.' }),
    createdAt: z.string().openapi({ description: 'Birthtime, falling back to mtime (ADR 0010).' }),
    durationSec: z.number().nullable().openapi({ description: 'null until metadata is read.' }),
    sourceUrl: z.string().nullable(),
    thumbnailUrl: z.string().openapi({
      description:
        'Relative: `api/library/<name>/thumbnail?[folder=<folder>&]v=<key>` on this app, never another site. The key changes with size and mtime.',
    }),
    media: MediaDetails.nullable().openapi({
      description:
        "null until probed in the background, or when the file couldn't be read (ADR 0010).",
    }),
  })
  .openapi('LibraryFile')
export type LibraryFile = z.infer<typeof LibraryFile>

export const LibraryResponse = z
  .object({
    files: z.array(LibraryFile).openapi({ description: 'Unsorted; the client sorts and filters.' }),
    libraryRev: z.number(),
  })
  .openapi('LibraryResponse')
export type LibraryResponse = z.infer<typeof LibraryResponse>

export const RenameRequest = z
  .object(
    { baseName: z.string({ error: '"baseName" must be text.' }) },
    { error: 'Expected a JSON object.' },
  )
  .openapi('RenameRequest')
export type RenameRequest = z.infer<typeof RenameRequest>

export const MoveRequest = z
  .object(
    {
      folder: z.string({ error: '"folder" must be text or null.' }).nullable().openapi({
        description:
          'Target folder, created when missing; null moves the file to the download root.',
      }),
    },
    { error: 'Expected a JSON object.' },
  )
  .openapi('MoveRequest')
export type MoveRequest = z.infer<typeof MoveRequest>

export const FileNameParam = z.object({
  name: z.string().openapi({
    param: { name: 'name', in: 'path' },
    description: 'The full file name, URL-encoded with `encodeURIComponent`.',
  }),
})

export const FolderQuery = z.object({
  folder: z
    .string({ error: '"folder" must be text.' })
    .optional()
    .openapi({
      param: { name: 'folder', in: 'query' },
      description: "The file's folder; omitted for a file in the download root.",
    }),
})

export const FileQuery = FolderQuery.extend({
  download: z
    .string({ error: '"download" must be text.' })
    .optional()
    .openapi({
      param: { name: 'download', in: 'query' },
      description: '`1` sends the file as an attachment (`Content-Disposition`).',
    }),
})
