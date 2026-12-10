# HTTP API

JSON over HTTP, all under `/api`. The UI addresses everything relative to its own URL (`api/…`, `./assets/…`), so the app can run behind a reverse proxy under a path prefix (ADR 0004). No authentication (ADR 0011). Types live in `src/shared/api.ts` and are used by both server and client.

## Conventions

- Request and response bodies are JSON unless noted. **Request** bodies are capped at 16 KiB: they only ever carry a URL, a name or a folder (ADR 0011). The exception is `POST /api/jobs/batch`, capped at 512 KiB. Responses are not capped.
- JSON responses are gzip-compressed when the client accepts it. The library listing is about 1 kB per file before compression (most of it media details, which compress well), so even tens of thousands of files fit in one response; there is no pagination.
- Timestamps are ISO 8601 strings in UTC. Sizes are bytes, durations are seconds.
- Errors use a non-2xx status and `{ "error": { "code": ErrorCode, "message": string } }`. `message` is human-readable and shown as is.

| `code`            | Status | Meaning                                                      |
| ----------------- | ------ | ------------------------------------------------------------ |
| `invalid_request` | 400    | Body or parameter missing or malformed                       |
| `invalid_url`     | 400    | Not an `http:`/`https:` URL                                  |
| `invalid_name`    | 400    | Name empty after sanitising (ADR 0007, 0015)                 |
| `not_found`       | 404    | Job, file or folder doesn't exist                            |
| `conflict`        | 409    | State doesn't allow the action, or the name is taken         |
| `probe_failed`    | 422    | yt-dlp couldn't read the URL; `message` is its `ERROR:` line |
| `unsupported`     | 422    | Live stream, multi-part video, or playlist without videos    |
| `internal`        | 500    | Unexpected server error                                      |

## Jobs

### Types

```ts
type JobState =
  | 'queued'
  | 'probing'
  | 'downloading'
  | 'processing'
  | 'cancelling'
  | 'done'
  | 'skipped' // already in the library; nothing downloaded or kept (ADR 0007)
  | 'failed'
  | 'interrupted'

interface Job {
  id: string // UUID
  url: string // as submitted
  customName: string | null // as submitted, unsanitised
  playlistTitle: string | null // set for jobs created from a playlist (POST /api/jobs/batch)
  videoId: string | null // after probe
  name: string | null // intended name without extension, e.g. "Blender - Sintel [eRsGyueVLvQ]"; after probe
  fileName: string | null // final name in /downloads, after finalise; may carry " (n)" (ADR 0007). When skipped: the existing file
  sourceUrl: string | null // probe's webpage_url
  state: JobState
  progress: JobProgress | null // downloading / processing only
  error: string | null // failed / interrupted only
  createdAt: string
  updatedAt: string
  finishedAt: string | null // done / skipped / failed
  folder: string | null // target folder, null for the root; when skipped: the existing file's folder (ADR 0015)
  folderFromUploader: boolean // the request left the folder to the server: the probe sets the uploader's
}

interface JobProgress {
  percent: number | null // 0–100 overall; null = unknown size (indeterminate bar)
  downloadedBytes: number
  totalBytes: number | null
  speedBps: number | null // current part
  etaSec: number | null // current part
  part: { index: number; count: number } | null // 1-based; null for single-format downloads
  postprocessor: string | null // e.g. "Merger", "EmbedThumbnail"; set while processing
}
```

### State machine

```
            ┌──────────── cancel ───────────► (removed)
            │
 create ─► queued ─► probing ─► downloading ─► processing ─► done ──10 s──► (removed)
            ▲          │  │          │  │          │  │
            │          │  └── cancel ┴──┴── cancel ┘  └─► (finalise: cancel refused)
            │          ▼                  ▼
            │       failed ◄── error in any active state, or finalise failure
            │          │       cancelling ──close──► cancelled ─► (removed)
            │          │
            └─ retry ──┤       restart: probing/downloading/processing ─► interrupted
                       └─ dismiss ─► (removed)          interrupted ── retry ─► queued
                                                        interrupted ── dismiss ─► (removed)

 probing ───── video already in library ──► skipped ──10 s──► (removed)
 processing ── finalise finds a copy ─────► skipped
```

A job whose video is already in the library (ADR 0007) ends as `skipped` instead of downloading or keeping a second copy: checked after the probe, and again at finalise.

Rules (ADR 0009): at most `maxConcurrent` jobs hold a slot (`probing`, `downloading`, `processing`, `cancelling`). `done` and `skipped` jobs are removed 10 s after finishing; `cancelled` jobs immediately after cleanup, so `cancelled` is a server-internal state and never appears in responses.

### `GET /api/jobs`

Polled by the client (ADR 0003). Returns all jobs, oldest first.

```ts
interface JobsResponse {
  jobs: Job[]
  slots: { used: number; max: number }
  libraryRev: number // bumped whenever the library index or its folders change (ADR 0010, 0015)
}
```

### `POST /api/jobs`

```ts
interface CreateJobRequest {
  url: string
  customName?: string // sent only when the user changed the suggestion (ADR 0007)
  folder?: string | null // omitted: the uploader's folder, picked by the job's probe; null: the root (ADR 0015)
}
```

`201` with the new `Job` in state `queued`. `400 invalid_url` if the URL isn't `http(s)`; `400 invalid_name` if `customName` or `folder` is empty after sanitising (ADR 0007, 0015), checked at once; `400 invalid_request` if `folder` is neither text nor null. A named folder is stored sanitised and created at finalise when missing; an existing folder that differs only by letter case is used instead. Playlist, live and unreadable URLs are detected by the job's probe and end as `failed`, not as request errors.

### `POST /api/jobs/batch`

Queues a playlist's picked videos (ADR 0008).

```ts
interface CreateJobsRequest {
  playlistTitle?: string // stored on every job as `playlistTitle`, trimmed and cut to 300 characters
  jobs: CreateJobRequest[] // 1–1000 items, in the order they should queue
}

interface CreateJobsResponse {
  jobs: Job[] // in request order, all `queued`
}
```

`201` with the new jobs. Every item is validated as for `POST /api/jobs` before any job is created, so the batch is all or none; an error message names the item (e.g. "Video 3: …"). `400 invalid_request` for an empty or too long list or a body over 512 KiB.

### `POST /api/jobs/:id/cancel`

- `queued`: the job is removed. `204`.
- `probing`, `downloading`, `processing`: the job moves to `cancelling`. `202` with the `Job`.
- Finalise in progress, or any other state: `409 conflict`.

### `POST /api/jobs/:id/retry`

Only for `failed` and `interrupted`. The job goes back to `queued` with `videoId`, `name`, `fileName`, `sourceUrl`, `progress`, `error` and `finishedAt` cleared, and `folder` too when `folderFromUploader` is set (the new probe picks it again). `200` with the `Job`; otherwise `409 conflict`.

### `DELETE /api/jobs/:id`

Dismiss. Only for `failed` and `interrupted`. `204`; otherwise `409 conflict`.

## Probe (preview)

### `POST /api/probe`

```ts
interface ProbeRequest {
  url: string
}

type ProbeResponse = VideoProbe | PlaylistProbe

interface VideoProbe {
  kind: 'video'
  videoId: string
  title: string | null
  uploader: string | null // uploader, else channel
  durationSec: number | null
  thumbnailUrl: string | null // the site's own thumbnail URL (yt-dlp `thumbnail`), loaded by the browser directly
  suggestedName: string // inferred base name without " [id]" and extension (ADR 0007)
  suffix: string // " [<id>].mp4" as displayed next to the name field
  suggestedFolder: string | null // the uploader's folder, sanitised as the server would; null without an uploader (ADR 0015)
  existingFile: FileRef | null // the library file that already holds this video, in any folder (ADR 0007)
}

interface PlaylistProbe {
  kind: 'playlist'
  playlistId: string
  title: string | null
  uploader: string | null // uploader, else channel
  linkable: boolean // a YouTube playlist a folder can be linked to (ADR 0016)
  suggestedFolder: string | null // for the whole batch: the folder linked to this playlist, else a new one named after it, linked when `linkable` (ADR 0016)
  entries: PlaylistEntry[] // in playlist order, without duplicates or nested lists
}

interface PlaylistEntry {
  videoId: string
  url: string // the video's own URL, used to create its job
  title: string | null
  uploader: string | null // the entry's uploader or channel, else the playlist's
  durationSec: number | null
  thumbnailUrl: string | null // the site's own thumbnail URL
  suggestedName: string
  suffix: string
  suggestedFolder: string | null // the entry uploader's folder
  existingFile: FileRef | null
  unavailable: string | null // why it can't be downloaded, e.g. "Private"; null when it can
}
```

`200` on success. `400 invalid_url`, `422 unsupported` (live stream, multi-part video, or a playlist without video entries) or `422 probe_failed` otherwise. Not persisted, takes no job slot (ADR 0008). The client debounces requests, aborts superseded ones, and ignores responses for a URL that is no longer in the field.

## Library

### Types

```ts
// A file is identified by its folder and its name (ADR 0015).
interface FileRef {
  folder: string | null // null for the root of the download folder
  name: string
}

interface LibraryFile {
  folder: string | null // null for the root
  name: string // full file name, unique within its folder
  baseName: string // editable part: name minus a trailing " [<id>]" and the extension
  suffix: string // protected part, e.g. " [aqz-KE-bpKQ].mp4" or ".mkv"
  kind: 'video' | 'audio' // from the extension
  size: number
  createdAt: string // birthtime, falling back to mtime (ADR 0010)
  durationSec: number | null // null until metadata is read
  sourceUrl: string | null
  thumbnailUrl: string // relative: `api/library/<name>/thumbnail?[folder=<folder>&]v=<key>` on this app, never another site; the key changes with size + mtime
  media: MediaDetails | null // null until probed in the background, or when the file couldn't be read (ADR 0010)
}

// From ffprobe. Bitrates are bits/s; fields ffprobe doesn't report are null.
interface MediaDetails {
  formatName: string | null // format_long_name, e.g. "QuickTime / MOV"
  bitRate: number | null // overall
  title: string | null // embedded tags (yt-dlp --embed-metadata)
  artist: string | null
  date: string | null // "YYYY-MM-DD" when the tag is a full date, else as tagged
  chapters: number
  video: VideoDetails | null // first video stream that isn't an attached cover
  audio: AudioDetails | null // default audio stream, else the first
}

interface VideoDetails {
  codec: string // ffprobe codec_name: "av1", "vp9", "h264", "hevc"…
  profile: string | null
  width: number
  height: number
  aspectRatio: string | null // display aspect ratio, e.g. "16:9"
  frameRate: number | null // average, e.g. 29.97
  bitRate: number | null // often missing in mkv/webm
  bitDepth: number | null
  chroma: string | null // e.g. "4:2:0"
  hdr: 'HDR10' | 'HLG' | null
}

interface AudioDetails {
  codec: string // "opus", "aac", "mp3"…
  profile: string | null
  channels: number | null
  channelLayout: string | null // e.g. "stereo", "5.1(side)"
  sampleRate: number | null // Hz
  bitRate: number | null
  language: string | null // ISO 639 tag; null when untagged
}

interface LibraryResponse {
  files: LibraryFile[] // unsorted; the client sorts and filters
  libraryRev: number
}
```

In paths, `:name` is the full file name, URL-encoded with `encodeURIComponent`. File names may contain any character the filesystem allows except `/` (spaces, `#`, `?`, `%`, full-width look-alikes), so encoding is required. A file in a folder adds `?folder=<folder>` (URL-encoded) to every file route; without it the file is in the root. The folder is a query parameter rather than a path segment because a reverse proxy that strips a path prefix may decode an encoded `/` (ADR 0004). The server decodes both and runs the ADR 0011 path checks before touching any file; a name or folder that fails them is `404 not_found`.

### `GET /api/library`

Rescans the download directory and its folders (joining a rescan that started after the latest mutation, ADR 0010) and returns `LibraryResponse`. The rescan also queues background probes for files without media details; their results bump `libraryRev` at most every 2 s while probing runs, and once more when it finishes. The client compares its `libraryRev` with the one polled from `GET /api/jobs` to know when to refetch, so a rescan that changes nothing must not bump it.

### `GET /api/library/:name/thumbnail`

`200 image/jpeg`. Thumbnails always come from the media file itself (embedded cover, else a video frame), never from an outside site. One is generated on the first request, stored as a JPEG in `/config/thumbs/` and recorded in the index, so later requests serve that JPEG without reading the media file. The browser may cache it indefinitely (`Cache-Control: private, max-age=31536000, immutable`); the URL changes when the file changes. `404 not_found` when the file is missing or no thumbnail can be made (audio without cover, unreadable file); the client then shows a placeholder.

### `GET /api/library/:name/file`

Streams the file with `Accept-Ranges: bytes`, honouring a single `bytes=` range (`206`). An unsatisfiable range is `416`; another unit or several ranges are ignored and the whole file is sent (`200`). `HEAD` returns the same headers without a body. The `Content-Type` comes from the extension. `?download=1` adds `Content-Disposition: attachment; filename="<ASCII fallback>"; filename*=UTF-8''<name>` (RFC 8187 encoding). Media responses are never compressed.

### `PATCH /api/library/:name`

```ts
interface RenameRequest {
  baseName: string
}
```

Renames to `sanitise(baseName) + suffix` (suffix protected, ADR 0010), in the same folder. `200` with the updated `LibraryFile`. `400 invalid_name`, `404 not_found`, or `409 conflict` when another file in that folder has that name (case-insensitive).

### `POST /api/library/:name/move`

```ts
interface MoveRequest {
  folder: string | null // target folder, created when missing; null moves the file to the root
}
```

Moves the file, keeping its index row (media details) and thumbnail (ADR 0015). A target that matches an existing folder by letter case only uses that folder. `200` with the updated `LibraryFile`; moving to the folder the file is already in changes nothing. `400 invalid_name` if `folder` is empty after sanitising, `400 invalid_request` if it is neither text nor null, `404 not_found`, or `409 conflict` when the target already holds a file with that name (case-insensitive) or a non-folder entry holds the folder name.

### `DELETE /api/library/:name`

Deletes the file, its index row and its thumbnail. `204`, or `404 not_found`.

## Folders

One level of folders inside the download folder (ADR 0015). In paths, `:folder` is the folder name, URL-encoded with `encodeURIComponent`, and goes through the ADR 0011 path checks; a folder that fails them is `404 not_found`. Names in requests are sanitised like file names (ADR 0007) and compared case-insensitively. Every change bumps `libraryRev`.

A folder whose name ends with ` [<playlistId>]` is linked to that YouTube playlist (ADR 0016). The API always uses the full name; clients show the label before the suffix. Linking, unlinking and renaming a linked folder are plain renames.

```ts
interface LibraryFolder {
  name: string
  empty: boolean // nothing at all in the directory on disk, so it can be deleted
}

interface FoldersResponse {
  folders: LibraryFolder[] // unsorted; the client sorts by name
}

interface FolderRequest {
  name: string
}
```

### `GET /api/folders`

`200` with `FoldersResponse`: every folder, empty ones included. Hidden directories, symlinks and anything nested deeper are not folders.

### `POST /api/folders`

Creates an empty folder from `FolderRequest`. `201` with the `LibraryFolder`. `400 invalid_name`, or `409 conflict` when any entry already has that name or another folder is already linked to the name's playlist.

### `PATCH /api/folders/:folder`

Renames the folder to `FolderRequest.name`; the files inside keep their names, index rows and thumbnails. A case-only rename works. `200` with the `LibraryFolder`. `400 invalid_name`, `404 not_found`, or `409 conflict` when another entry has that name (folders are never merged) or another folder is already linked to the new name's playlist.

### `POST /api/folders/:folder/check`

Checks a playlist-linked folder for new videos (ADR 0016). The server probes the playlist and creates one batch of jobs, into this folder and labelled with the playlist title, for the entries that are available, not in the library (any folder) and without an unfinished job. No body.

```ts
interface CheckFolderResponse {
  playlistTitle: string | null
  queued: Job[] // in playlist order; empty when there is nothing new
  pending: number // new videos left out because their job hasn't finished
  remaining: number // new videos beyond one batch (MAX_BATCH_JOBS), for a later check
}
```

`200` with `CheckFolderResponse`. `404 not_found`, `400 invalid_request` when the folder isn't linked, or `422 probe_failed` with yt-dlp's `ERROR:` line. A check already running for the folder is joined.

### `DELETE /api/folders/:folder`

Deletes the folder when it is completely empty on disk. `204`, `404 not_found`, or `409 conflict` with a message saying whether media files or other (hidden, non-media) files are in the way.

## Web app

Outside `/api`, the server serves the built UI: `/` (and `/index.html`) with `Cache-Control: no-cache`, so an upgrade is picked up at once, and the content-hashed `/assets/*` as immutable. The UI routes on the URL hash, so any other path is a plain `404`.

## yt-dlp

```ts
interface YtdlpStatus {
  version: string // `yt-dlp --version` of the working copy in /config/bin (ADR 0005)
  latestVersion: string | null // newest release on GitHub; null until checked, or if the check failed
  updateAvailable: boolean | null // latestVersion is newer than version; null if latestVersion is null
  updating: boolean
  lastUpdate: {
    at: string
    fromVersion: string
    toVersion: string | null // null if the update failed
    error: string | null
  } | null // stored in SQLite, so it survives restarts; null until the first attempt
}
```

### `GET /api/ytdlp`

`200` with `YtdlpStatus`. When the cached latest release is stale (ADR 0005), the server checks GitHub first (10 s timeout); a failed check still returns `200`, with `latestVersion: null`.

### `POST /api/ytdlp/update`

Runs `yt-dlp -U` (ADR 0005) and responds when it finishes (60 s timeout): `200` with the new `YtdlpStatus`. `409 conflict` if an update is already running.
