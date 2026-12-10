// Wire types for the HTTP API; see docs/design/api.md.

export type ErrorCode =
  | 'invalid_request'
  | 'invalid_url'
  | 'invalid_name'
  | 'not_found'
  | 'conflict'
  | 'probe_failed'
  | 'unsupported'
  | 'internal'

export interface ErrorResponse {
  error: { code: ErrorCode; message: string }
}

export type JobState =
  | 'queued'
  | 'probing'
  | 'downloading'
  | 'processing'
  | 'cancelling'
  | 'done'
  | 'skipped'
  | 'failed'
  | 'interrupted'

export interface JobProgress {
  percent: number | null
  downloadedBytes: number
  totalBytes: number | null
  speedBps: number | null
  etaSec: number | null
  part: { index: number; count: number } | null
  postprocessor: string | null
}

export interface Job {
  id: string
  url: string
  customName: string | null
  playlistTitle: string | null
  videoId: string | null
  name: string | null
  fileName: string | null
  sourceUrl: string | null
  state: JobState
  progress: JobProgress | null
  error: string | null
  createdAt: string
  updatedAt: string
  finishedAt: string | null
  /** Target folder; null is the download root. Set after the probe when `folderFromUploader`. */
  folder: string | null
  /** True when the request left the folder to the job's probe (the uploader's folder). */
  folderFromUploader: boolean
}

export interface JobsResponse {
  jobs: Job[]
  slots: { used: number; max: number }
  libraryRev: number
}

export interface CreateJobRequest {
  url: string
  customName?: string
  /** Omitted: the uploader's folder; null: the download root (ADR 0015). */
  folder?: string | null
}

export interface CreateJobsRequest {
  playlistTitle?: string
  jobs: CreateJobRequest[]
}

export interface CreateJobsResponse {
  jobs: Job[]
}

/** Upper bound on `CreateJobsRequest.jobs` (ADR 0011). */
export const MAX_BATCH_JOBS = 1000

export interface ProbeRequest {
  url: string
}

export interface VideoProbe {
  kind: 'video'
  videoId: string
  title: string | null
  uploader: string | null
  durationSec: number | null
  thumbnailUrl: string | null
  suggestedName: string
  suffix: string
  /** The uploader's folder name, sanitised as the server would; null when there is no uploader. */
  suggestedFolder: string | null
  existingFile: FileRef | null
}

export interface PlaylistEntry {
  videoId: string
  url: string
  title: string | null
  uploader: string | null
  durationSec: number | null
  thumbnailUrl: string | null
  suggestedName: string
  suffix: string
  suggestedFolder: string | null
  existingFile: FileRef | null
  unavailable: string | null
}

export interface PlaylistProbe {
  kind: 'playlist'
  playlistId: string
  title: string | null
  uploader: string | null
  /** A YouTube playlist a folder can be linked to (ADR 0016). */
  linkable: boolean
  /** The folder linked to this playlist, else a new one named after it (ADR 0016). */
  suggestedFolder: string | null
  entries: PlaylistEntry[]
}

export type ProbeResponse = VideoProbe | PlaylistProbe

/** A library file: its folder (null for the download root) and its file name. */
export interface FileRef {
  folder: string | null
  name: string
}

export interface LibraryFile {
  /** null for the download root. */
  folder: string | null
  name: string
  baseName: string
  suffix: string
  kind: 'video' | 'audio'
  size: number
  createdAt: string
  durationSec: number | null
  sourceUrl: string | null
  thumbnailUrl: string
  /** null until the file has been probed, or when it couldn't be read. */
  media: MediaDetails | null
}

/** Technical details read from the file with ffprobe (ADR 0010). */
export interface MediaDetails {
  /** ffprobe's `format_long_name`, e.g. "QuickTime / MOV". */
  formatName: string | null
  /** Overall bitrate, bits/s. */
  bitRate: number | null
  /** Tags written by `--embed-metadata`. */
  title: string | null
  artist: string | null
  /** "YYYY-MM-DD" when the tag is a date, otherwise the raw tag. */
  date: string | null
  chapters: number
  /** First video stream that isn't an attached cover. */
  video: VideoDetails | null
  /** Default audio stream, else the first. */
  audio: AudioDetails | null
}

export interface VideoDetails {
  /** ffprobe's `codec_name`: av1, vp9, h264, hevc… */
  codec: string
  profile: string | null
  width: number
  height: number
  aspectRatio: string | null
  frameRate: number | null
  bitRate: number | null
  bitDepth: number | null
  /** Chroma subsampling, e.g. "4:2:0". */
  chroma: string | null
  hdr: 'HDR10' | 'HLG' | null
}

export interface AudioDetails {
  codec: string
  profile: string | null
  channels: number | null
  channelLayout: string | null
  sampleRate: number | null
  bitRate: number | null
  /** ISO 639 tag; null when untagged ("und"). */
  language: string | null
}

export interface LibraryResponse {
  files: LibraryFile[]
  libraryRev: number
}

export interface RenameRequest {
  baseName: string
}

export interface MoveRequest {
  /** Target folder, created when missing; null moves the file to the download root. */
  folder: string | null
}

export interface LibraryFolder {
  name: string
  /** Nothing at all in the directory on disk, so it can be deleted. */
  empty: boolean
}

export interface FoldersResponse {
  folders: LibraryFolder[]
}

export interface FolderRequest {
  name: string
}

/** The outcome of checking a playlist-linked folder for new videos (ADR 0016). */
export interface CheckFolderResponse {
  playlistTitle: string | null
  /** Jobs created for the playlist's videos that aren't in the library yet. */
  queued: Job[]
  /** Videos left out because a job for them hasn't finished yet. */
  pending: number
  /** New videos beyond one batch (`MAX_BATCH_JOBS`), for a later check. */
  remaining: number
}

export interface YtdlpStatus {
  version: string
  /** Newest release on GitHub; null until checked or when the check failed. */
  latestVersion: string | null
  /** Null when `latestVersion` is unknown. */
  updateAvailable: boolean | null
  updating: boolean
  lastUpdate: {
    at: string
    fromVersion: string
    toVersion: string | null
    error: string | null
  } | null
}

/** States in which a job can still be cancelled (docs/design/api.md). */
export const CANCELLABLE_JOB_STATES: readonly JobState[] = [
  'queued',
  'probing',
  'downloading',
  'processing',
]

export const ACTIVE_JOB_STATES: readonly JobState[] = [
  'queued',
  'probing',
  'downloading',
  'processing',
  'cancelling',
]
