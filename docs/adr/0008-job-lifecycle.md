# 0008 — Job lifecycle, concurrency and persistence

## Context

Downloads run on the server, independent of the browser. They run in parallel up to a limit, can be cancelled, survive restarts sensibly, and shouldn't clutter the list. Parallel yt-dlp processes with separate work directories don't interfere with each other, including through yt-dlp's shared cache.

## Decision

**States:**

```
            ┌──────────── cancel ───────────► (removed)
            │
 create ─► queued ─► probing ─► downloading ─► processing ─► done ──► (removed)
            ▲          │  │          │  │          │  │
            │          │  └── cancel ┴──┴── cancel ┘  └─► (finalise: cancel refused)
            │          ▼                  ▼
            │       failed ◄── error in any active state, or finalise failure
            │          │       cancelling ──close──► cancelled ─► (removed)
            │          │
            └─ retry ──┤       restart: probing/downloading/processing ─► interrupted
                       └─ dismiss ─► (removed)          interrupted ── retry ─► queued
                                                        interrupted ── dismiss ─► (removed)

 probing ───── video already in library ──► skipped ──► (removed)
 processing ── finalise finds a copy ─────► skipped
```

- `skipped`: the video is already in the library (ADR 0009), found after the probe or at finalise. Nothing new is kept, and the job points at the existing file.
- **Concurrency:** a configurable number of jobs hold a slot at once: those probing, downloading, processing or cancelling. A slot is released only once the process has fully closed. The rest wait in order as `queued`.
- **Progress** is overall progress across the parts being downloaded, as bytes, percent, speed and ETA. When the size is unknown, the progress is indeterminate rather than guessed.
- **Cancel** removes a queued job at once. An active job goes to `cancelling` while its process is killed (ADR 0001), then to `cancelled`; a cancelled process never ends as `failed`. Once finalise has started, cancel is refused and the job completes.
- **Failure:** a non-zero exit that wasn't a cancel, or a failed finalise, ends as `failed` with yt-dlp's last error message.
- **Auto-clear:** `done` and `skipped` jobs disappear a few seconds after finishing and `cancelled` ones at once. `failed` and `interrupted` jobs stay until Retry, which queues them again and re-probes, or Dismiss.
- **Persistence:** jobs live in SQLite. Rows are written on state changes, not on progress ticks. `cancelled` jobs are never stored.
- **Restart:** finished and cancelling jobs are purged, active jobs become `interrupted`, and all work in progress on disk is removed. There is no resume. Queued jobs stay queued, and the queue starts once the start-up yt-dlp update (ADR 0005) has finished or timed out.
- **Shutdown:** the server kills every job's process group and marks the jobs `interrupted` before exiting, so detached yt-dlp processes don't outlive it.
- **On `done`,** finalise has moved the file into place and added it to the library index with its source URL, bumping the library revision (ADR 0003, 0009). A `skipped` job changes nothing in the library.

## Consequences

- The job list shows only what's in flight or needs attention.
- No resume of partial downloads after a restart. Retry starts from scratch.
- `cancelled` is internal to the server: it never appears in API responses.
