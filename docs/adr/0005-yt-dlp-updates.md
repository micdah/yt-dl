# 0005 — Keeping yt-dlp up to date

## Context

YouTube changes break older yt-dlp versions; releases ship every 2–4 weeks. `yt-dlp -U` works for the one-file binary if its path is writable, and is refused for the one-dir build (`docs/research/yt-dlp.md`). A binary inside the image loses its updates whenever the container is recreated.

## Decision

- **Two copies:**
  - The image ships a **pinned** one-file binary at `/opt/yt-dlp/yt-dlp` as a read-only baseline (ADR 0004).
  - Renovate bumps the pinned version (ADR 0014). The build checks the binary against the release's `SHA2-256SUMS`.
  - The app always runs the **working copy** at `/config/bin/yt-dlp`, which lives on the persistent `/config` volume.
- **On server start:**
  1. If the working copy is missing, or reports an older version than the bundled one, copy the bundled binary over it. yt-dlp versions are dates (`2026.12.06`, optionally `.N`), compared numerically per component. A newer image therefore still brings a newer baseline, while updates applied in the app survive restarts and recreation.
  2. Run `yt-dlp -U` on the working copy in the background (60 s timeout, failures logged and recorded). The HTTP server is available immediately. Only the job queue waits until the update finishes or times out (ADR 0009), so resumed or new jobs don't run on a stale binary.
- **In the UI:** the current version and an **Update yt-dlp** button.
  - `POST /api/ytdlp/update` runs the same update and returns the new status.
  - `GET /api/ytdlp` returns the version, whether an update is running, and the last update.
  - Only one update runs at a time.
- **Persisted status:** the last update attempt (time, from/to version, error) is stored in SQLite, so it survives restarts.
- Running jobs are unaffected: they already loaded the old binary, and new jobs pick up the new one.

## Consequences

- The active binary can differ from the bundled one. The UI shows which version is active.
- Deleting `/config/bin/yt-dlp` resets to the bundled version on the next start.
- Updating needs network access to GitHub. Without it, the current working copy keeps working.
