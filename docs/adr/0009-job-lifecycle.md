# 0009 — Job lifecycle, concurrency and persistence

## Context

Downloads run server-side, independent of the browser. They run in parallel up to a limit, are cancellable, survive restarts sensibly, and don't clutter the list.

## Decision

**States:** `queued → probing → downloading → processing → done`, plus `skipped`, `cancelling → cancelled`, `failed` and `interrupted`.

- `skipped`: the video is already in the library (ADR 0007), found after the probe or at finalise. Nothing new is kept, and `folder` and `fileName` are those of the existing file.

**Job fields:** id, url, customName?, playlistTitle? (set when the job was created from a playlist, ADR 0008, or by checking a playlist-linked folder, ADR 0016), videoId and name (after probe), fileName (after finalise, or the existing file when skipped), folder and folderFromUploader (ADR 0015: the target folder, null for the root; when the request left it to the server, the probe sets it to the uploader's, and finalise sets the spelling found on disk), sourceUrl, state, progress (bytes done/total, percent, speed, eta, current part `n/m`), error?, createdAt, updatedAt, finishedAt (done/skipped/failed).

- **Concurrency:** at most `MAX_CONCURRENT` (default 3) jobs hold a slot, meaning `probing`, `downloading`, `processing` or `cancelling`. A slot is released only after the process `close` event. The rest wait FIFO as `queued`.
- **Progress:**
  - Overall percent = bytes downloaded across parts ÷ the sum of part sizes from `FORMATS`.
  - If `FORMATS` is empty (single-format, e.g. the `b` fallback) or has no sizes, use the progress line's `total_bytes`, then `total_bytes_estimate`. If neither exists, the percent is unknown and the UI shows an indeterminate bar.
  - Speed and ETA come from the current part. A postprocessor event switches the state to `processing`.
- **Cancel:** allowed in `queued` (removed at once) and in the active states.
  - Active jobs go to `cancelling` while the process is killed (ADR 0001).
  - On `close`: clean up, then `cancelled`. A process killed by cancel is never marked `failed`.
  - No Retry or Dismiss is offered during `cancelling`.
  - Once finalise (the app's move into `/downloads`) has started, cancel is refused and the job completes as `done` (or `skipped`, when finalise finds the video already in the library).
- **Batches:** a playlist's picked videos are created in one request, all or none, in playlist order, and then queue like any other jobs.
- **Failure:** a non-zero exit (not from cancel), or a failed finalise, sets `failed`. The message is the last `ERROR:` line from stderr, and the job dir is removed.
- **Auto-clear (server-side):**
  - `done` and `skipped` jobs are removed **10 s** after finishing.
  - `cancelled` jobs are removed immediately.
  - `failed` and `interrupted` jobs stay until **Retry** (back to `queued`, re-probed; a chosen folder is kept, and a folder left to the server is picked again by the new probe, ADR 0015) or **Dismiss**.
- **Persistence:** jobs live in SQLite (`/config/yt-dl.db`). Rows are written on state changes, not on progress ticks.
- **Startup:**
  1. Purge `done`, `skipped` and `cancelling` rows (`cancelled` jobs are never stored).
  2. `probing`, `downloading` and `processing` become `interrupted`.
  3. Remove all of `/downloads/.incomplete/*`.
  4. `queued` jobs stay queued. The queue starts once the start-up yt-dlp update (ADR 0005) has finished or timed out.
- **Shutdown:** on SIGTERM/SIGINT the server kills all job process groups (SIGTERM, short grace, SIGKILL), marks them `interrupted` (or removes them, if a cancel was already under way), then exits, so detached yt-dlp processes don't outlive the server.
- **On `done`:** the finalise step moves the file into its folder, creating the folder when missing (ADR 0015), upserts the file into the library index with its source URL and bumps `libraryRev` (ADR 0003, 0010). A `skipped` job changes nothing in the library and doesn't bump it.

## Consequences

- The job list shows only what's in flight or needs attention.
- No resume of partial downloads after a restart. Retry restarts from scratch.
