// What a preview says about a video before it is downloaded (ADR 0007).
import type { FileRef, PlaylistEntry, VideoProbe } from '../shared/schemas/index.ts'
import { defaultFolder, inferredBaseName, sanitiseId, type VideoIdentity } from './naming.ts'
import type { EntryInfo } from './ytdlp/probe.ts'

export type VideoNaming = Pick<
  VideoProbe,
  'suggestedName' | 'suffix' | 'suggestedFolder' | 'existingFile'
>

/** Name, suffix and folder suggestions, and the library file that already holds the video. */
export function videoNaming(
  videoId: string,
  video: VideoIdentity,
  existing: ReadonlyMap<string, FileRef>,
): VideoNaming {
  const id = sanitiseId(videoId)
  return {
    suggestedName: inferredBaseName(video),
    suffix: ` [${id}].mp4`,
    suggestedFolder: defaultFolder(video),
    existingFile: existing.get(id) ?? null,
  }
}

export function playlistEntry(
  entry: EntryInfo,
  existing: ReadonlyMap<string, FileRef>,
): PlaylistEntry {
  return {
    videoId: entry.videoId,
    url: entry.url,
    title: entry.title,
    uploader: entry.uploader ?? entry.channel,
    durationSec: entry.durationSec,
    thumbnailUrl: entry.thumbnailUrl,
    ...videoNaming(entry.videoId, { ...entry, id: entry.videoId }, existing),
    unavailable: entry.unavailable,
  }
}
