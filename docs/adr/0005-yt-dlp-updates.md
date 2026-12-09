# 0005 — Keeping yt-dlp up to date

## Context
YouTube changes break older yt-dlp versions; releases ship every 2–4 weeks. `yt-dlp -U` works for the one-file binary if its path is writable, and is refused for the one-dir build (`docs/research/yt-dlp.md`).

## Decision
- The image ships a **pinned** one-file binary (reproducible baseline), owned by `PUID:PGID` at runtime (ADR 0004).
- On server start, the app runs `yt-dlp -U` in the background (60 s timeout, failures logged and ignored). The HTTP server is available immediately. Only the job queue waits until the update finishes or times out (ADR 0009), so resumed or new jobs don't run on a stale binary.
- The UI shows the current yt-dlp version and an **Update yt-dlp** button: `POST /api/ytdlp/update` runs the same update and returns old/new version or the error. `GET /api/ytdlp` returns the version and whether an update is running. Only one update runs at a time.
- Running jobs are unaffected: they already loaded the old binary, and new jobs pick up the new one.

## Consequences
- Updates don't survive container re-creation, but the start-up update re-applies them.
- The runtime binary can differ from the pinned version. The UI shows which version is active.
- Needs network access to GitHub. Without it the pinned version keeps working.
