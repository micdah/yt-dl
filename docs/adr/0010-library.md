# 0010 — Library

## Context

The Library browses what's actually in `/downloads`, including files added, renamed or deleted outside the app (Plex, other SMB clients, the server itself). inotify can't see server-side SMB changes. A rescan of 1,000 files on the share takes ~140 ms (`docs/research/library.md`). The UI has no push channel (ADR 0003).

## Decision

- **Source of truth:** the filesystem. SQLite in `/config` is a **cache** only.
- **Scope:** regular files directly in `/downloads` (no recursion) with media extensions `mp4 m4v mkv webm mov avi m4a mp3 opus ogg flac wav aac`. Skip hidden entries (leading `.`, which includes `.incomplete`) and symlinks.
- **Index (`files` table):** name (PK, **exact** name, since local volumes may be case-sensitive), size, mtimeMs, createdMs, durationSec?, sourceUrl?, hasCover?, thumbKey?, metaFailed?, firstSeen.
- **Serial mutation queue:** these operations run one at a time through a single in-process queue, so none of them work from stale state:
  - reconcile (rescan);
  - rename;
  - delete;
  - job finalise (ADR 0001).

  Every mutation that changes the index bumps `libraryRev`; a rescan that finds nothing new leaves it unchanged, so polling clients don't refetch in a loop (ADR 0003). A `GET /api/library` joins a queued or running rescan only if that rescan started after the latest mutation; otherwise it enqueues a new one.
- **Rescan:** runs on startup and on each `GET /api/library`. It does a readdir and stat, then reconciles:
  - new files are inserted;
  - a size or mtime change resets metadata and the thumbnail;
  - missing files are **pruned**, together with their thumbnail;
  - orphan thumbnails are deleted.

  There is **no file watcher and no periodic rescan**.
- **Created date:** `birthtime` (the real SMB creation time), falling back to `mtime` when it is 0.
- **Metadata and thumbnails:** generated lazily on the first `GET /api/library/:name/thumbnail`.
  - `ffprobe` provides the duration, the `comment`/`purl` tag (used as the source URL when it is an http(s) URL) and whether an attached cover exists.
  - The thumbnail is the embedded cover if present, otherwise a video frame at 10 % of the duration, scaled to 480 px wide JPEG.
  - It is written to `/config/thumbs/<hash(name,size,mtime)>.jpg` via a temp file and `rename`.
  - Concurrent requests for the same file share one generation.
  - A failure sets `metaFailed`, so the UI shows a placeholder and there are no retries until the file changes.
  - Audio without a cover also gets a placeholder.
  - Our own downloads get their source URL and duration from the job's probe at finalise time, so both show before the first thumbnail request.
- **Operations** (all through the path-safety helper, ADR 0011):
  - **Rename:** the extension and a trailing ` [<id>]` suffix (ADR 0007 parse rule) are protected. Only the part before them is editable, and files without a suffix are edited freely. This also protects tags like ` [1080p]` on external files, which is acceptable. Uses the ADR 0007 sanitiser and byte budget. **Rejected** if another file has that name (case-insensitive, excluding the file itself, so case-only renames work). Moves the index row and thumbnail.
  - **Delete:** after confirmation in the UI; removes the file, the index row and the thumbnail.
  - **Play in browser:** `<video>`/`<audio>` from a dedicated media route with HTTP Range support. The route validates first, then streams the file. Generic static serving is never used for `/downloads`. See the AV1 caveat in ADR 0006.
  - **Download to browser:** the same route with `Content-Disposition: attachment`.
  - **Source link:** shown when `sourceUrl` is known.
- **Sorting** (name or created date, asc/desc; **default name ascending**, case-insensitive) and **search** (name substring, with an inline clear button) are done client-side.

## Consequences

- External changes appear the next time the Library is opened or refreshed. That is accepted (ADR 0003).
- The first view of a large existing directory fills in thumbnails progressively (lazy `<img>`).
- Files are identified by name, which is unique because the library is top-level only.
