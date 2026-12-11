# 0010 — Library

## Context

The Library browses what's actually in `/downloads`, including files added, renamed or deleted outside the app (Plex, other SMB clients, the server itself). inotify can't see server-side SMB changes. A rescan of 1,000 files on the share takes ~140 ms (`docs/research/library.md`). The UI has no push channel (ADR 0003).

## Decision

- **Source of truth:** the filesystem. SQLite in `/config` is a **cache** only.
- **Scope:** regular files directly in `/downloads` or directly in one of its folders (one level, ADR 0015), with media extensions `mp4 m4v mkv webm mov avi flv 3gp ts mpg mpeg wmv m4a mp3 opus ogg flac wav aac`. These include what the `b` format fallback can produce on other sites (ADR 0006), so finished downloads always appear. Skip hidden entries (leading `.`, which includes `.incomplete`) and symlinks, both files and folders; anything deeper than one folder is ignored.
- **Index (`files` table):** path (PK: the **exact** name, or `folder/name` for a file in a folder, since local volumes may be case-sensitive), size, mtime_ms, created_ms, duration_sec?, source_url?, meta_done, media (JSON of the ffprobe result; `null` with `meta_done = 1` means the file couldn't be read), thumb (`null`: not generated yet; `''`: none possible; otherwise the JPEG's name in the thumbs dir).
- **Serial mutation queue:** these operations run one at a time through a single in-process queue, so none of them work from stale state:
  - reconcile (rescan);
  - rename;
  - move;
  - delete;
  - folder create, rename and delete (ADR 0015);
  - job finalise (ADR 0001).

  Every mutation that changes the index or the folders bumps `libraryRev` (seeded from the clock at start, so it never repeats across restarts); a rescan that finds nothing new leaves it unchanged, so polling clients don't refetch in a loop (ADR 0003). A `GET /api/library` joins a queued or running rescan only if that rescan started after the latest mutation; otherwise it enqueues a new one.
- **Rescan:** runs on startup and on each `GET /api/library`. It reads the root and each folder and stats the media files, then reconciles:
  - new files are inserted;
  - a size or mtime change resets metadata (including the media details) and the thumbnail;
  - missing files are **pruned**, together with their thumbnail;
  - orphan thumbnails are deleted.

  There is **no file watcher and no periodic rescan**.
- **Created date:** `birthtime` (the real SMB creation time), falling back to `mtime` when it is 0.
- **Media details:** each file is probed with `ffprobe` once per version (path, size, mtime), in the background.
  - Every rescan and every finalise queues the files not probed yet; background probes run 2 at a time. A thumbnail request probes its file at once rather than waiting in that queue. Concurrent requests for the same file version share one probe; a result for a version that changed meanwhile is discarded.
  - Results are stored in `media`. They bump `libraryRev` at most every 2 s while probing runs, and once more when it finishes, so polling clients refetch and the details appear without a reload.
  - It provides the duration, the `comment`/`purl` tag (used as the source URL when it is an http(s) URL), whether an attached cover exists, and the details shown in the UI: container, overall bitrate, embedded title/artist/date, chapter count; for the first video stream that isn't a cover: codec, profile, size, display aspect ratio, frame rate, bitrate, bit depth, chroma subsampling, HDR transfer (HDR10/HLG); for the default audio stream: codec, profile, channels and layout, sample rate, bitrate, language.
  - A failure is recorded (`meta_done = 1`, `media = null`), with no retries until the file changes.
  - A schema migration that changes what is stored resets `meta_done`, so every file is probed again; thumbnails are kept.
  - Files the app downloaded get their source URL and duration from the job's yt-dlp probe at finalise time, so both show before the file is probed.
- **Thumbnails:** generated lazily on the first `GET /api/library/:name/thumbnail` (with `?folder=` for a file in a folder), from the stored probe (probing first if it hasn't run yet).
  - The thumbnail is the embedded cover if present, otherwise a video frame at 10 % of the duration, scaled to 480 px wide JPEG.
  - It is written to `/config/thumbs/<hash(path,size,mtime)>.jpg` via a temp file and `rename`.
  - Concurrent requests for the same file share one generation.
  - A failure records `thumb = ''`, so the UI shows a placeholder and there are no retries until the file changes.
  - Audio without a cover also gets a placeholder.
- **Operations** (all through the path-safety helper, ADR 0011):
  - **Rename:** the extension and a trailing ` [<id>]` suffix (ADR 0007 parse rule) are protected. Only the part before them is editable, and files without a suffix are edited freely. This also protects tags like ` [1080p]` on external files, which is acceptable. Uses the ADR 0007 sanitiser and byte budget. **Rejected** if another file in the same folder has that name (case-insensitive, excluding the file itself, so case-only renames work). A case-only rename goes through a hidden temporary name, because on the case-insensitive share a direct rename is a silent no-op. The result is verified on disk: if the share still didn't apply it (a stale kernel lookup of the new name), the file is moved back and the rename is rejected with a message. Moves the index row and thumbnail.
  - **Move to another folder, and folder create, rename and delete:** see ADR 0015.
  - **Delete:** after confirmation in the UI; removes the file, the index row and the thumbnail.
  - **Play in browser:** `<video>`/`<audio>`, which doesn't start until the user presses play, from a dedicated media route with HTTP Range support. The route validates first, then streams the file. Generic static serving is never used for `/downloads`. See the AV1 caveat in ADR 0006.
  - **Download to browser:** the same route with `Content-Disposition: attachment`.
  - **Source link:** shown when `sourceUrl` is known.
- **Sorting** (name or date, asc/desc; **default name ascending**, case-insensitive, with the folder breaking a tie between equal names), **search** (name substring, with an inline clear button) and the **folder selection** (ADR 0015) are done client-side. The chosen sort is remembered per browser. Search applies within the selected folder.
- **Sort date:** the upload date when the file's embedded date tag (`media.date`, written by yt-dlp's `--embed-metadata`) is a whole day (`YYYY-MM-DD`), otherwise the created date. Partial tags such as a year are ignored. The tile and player show this same date (see `docs/design/README.md`). Name breaks a tie.

## Consequences

- External changes appear the next time the Library is opened or refreshed. That is accepted (ADR 0003).
- The first view of a large existing directory fills in thumbnails progressively (lazy `<img>`).
- The upload date comes from the probe, so a new download sorts by its created date until its background probe finishes, then moves to its upload date.
- After a migration that resets `meta_done`, or a large copy into the directory from outside, media details fill in progressively as probes finish; `libraryRev` changes every few seconds until probing is done, so polling clients refetch the list (and the server rescans) that often meanwhile.
- Files are identified by folder and name (ADR 0015); a name is unique within its folder.
