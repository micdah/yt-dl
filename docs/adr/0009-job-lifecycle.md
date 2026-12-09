# 0009 — Job lifecycle, concurrency and persistence

## Context
Downloads run server-side, independent of the browser. They run in parallel up to a limit, are cancellable, survive restarts sensibly, and don't clutter the list.

## Decision
**States:** `queued → probing → downloading → processing → done`, plus `cancelling → cancelled`, `failed` and `interrupted`.

**Job fields:** id, url, mode (video/audio), customName?, videoId and name (after probe), fileName (after finalise), sourceUrl, state, progress (bytes done/total, percent, speed, eta, current part `n/m`), error?, createdAt, updatedAt.

- **Concurrency:** at most `MAX_CONCURRENT` (default 3) jobs hold a slot, meaning `probing`, `downloading`, `processing` or `cancelling`. A slot is released only after the process `close` event. The rest wait FIFO as `queued`.
- **Progress:**
  - Overall percent = bytes downloaded across parts ÷ the sum of part sizes from `FORMATS`.
  - If `FORMATS` is empty (single-format, e.g. every audio job) or has no sizes, use the progress line's `total_bytes`, then `total_bytes_estimate`. If neither exists, the percent is unknown and the UI shows an indeterminate bar.
  - Speed and ETA come from the current part. A postprocessor event switches the state to `processing`.
- **Cancel:** allowed in `queued` (removed at once) and in the active states.
  - Active jobs go to `cancelling` while the process is killed (ADR 0001).
  - On `close`: clean up, then `cancelled`. A process killed by cancel is never marked `failed`.
  - No Retry or Dismiss is offered during `cancelling`.
  - Once finalise (the app's move into `/downloads`) has started, cancel is refused and the job completes as `done`.
- **Failure:** a non-zero exit (not from cancel), or a failed finalise, sets `failed`. The message is the last `ERROR:` line from stderr, and the job dir is removed.
- **Auto-clear (server-side):**
  - `done` jobs are removed **10 s** after finishing.
  - `cancelled` jobs are removed immediately.
  - `failed` and `interrupted` jobs stay until **Retry** (back to `queued`, re-probed) or **Dismiss**.
- **Persistence:** jobs live in SQLite (`/config/yt-dl.db`). Rows are written on state changes, not on progress ticks.
- **Startup:**
  1. Purge `done` and `cancelled` rows.
  2. `probing`, `downloading`, `processing` and `cancelling` become `interrupted`.
  3. Remove all of `/downloads/.incomplete/*`.
  4. `queued` jobs stay queued. The queue starts once the start-up yt-dlp update (ADR 0005) has finished or timed out.
- **Shutdown:** on SIGTERM/SIGINT the server kills all job process groups (SIGTERM, short grace, SIGKILL), marks them `interrupted`, then exits, so detached yt-dlp processes don't outlive the server.
- **On `done`:** the finalise step upserts the file into the library index with its source URL and bumps `libraryRev` (ADR 0003, 0010).

## Consequences
- The job list shows only what's in flight or needs attention.
- No resume of partial downloads after a restart. Retry restarts from scratch.
