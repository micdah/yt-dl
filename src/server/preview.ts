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

/** `signInFailures`: reasons by sanitised id for videos whose download needed sign-in. */
export function playlistEntry(
  entry: EntryInfo,
  existing: ReadonlyMap<string, FileRef>,
  signInFailures: ReadonlyMap<string, string>,
): PlaylistEntry {
  const naming = videoNaming(entry.videoId, { ...entry, id: entry.videoId }, existing)
  // A remembered failure is moot once the video is in the library, however it got there.
  const signInReason = naming.existingFile
    ? null
    : (signInFailures.get(sanitiseId(entry.videoId)) ?? null)
  return {
    videoId: entry.videoId,
    url: entry.url,
    title: entry.title,
    uploader: entry.uploader ?? entry.channel,
    durationSec: entry.durationSec,
    thumbnailUrl: entry.thumbnailUrl,
    ...naming,
    unavailable: entry.unavailable ?? signInReason,
  }
}
