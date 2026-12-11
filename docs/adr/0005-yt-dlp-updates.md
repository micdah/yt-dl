# 0005 — Keeping yt-dlp up to date

## Context

YouTube changes break older yt-dlp versions, and releases ship every few weeks. `yt-dlp -U` works for the one-file binary if its path is writable, and is refused for the one-dir build (`docs/research/yt-dlp.md`). A binary inside the image loses its updates whenever the container is recreated.

## Decision

- **Two copies.** The image ships a pinned baseline (ADR 0004), bumped by Renovate (ADR 0012). The app always runs a working copy on the persistent `/config` volume.
- **On start,** the baseline replaces the working copy when that copy is missing, unusable or older. A newer image therefore still brings a newer baseline, while updates applied in the app survive restarts and recreation. The server then self-updates the working copy in the background, with a time limit. The HTTP server is available at once; only the job queue waits for the update to finish or time out (ADR 0008), so jobs don't start on a stale binary.
- **Release check:** the server asks GitHub for the latest stable release, the source `-U` uses, and compares it with the working copy. The answer is cached for hours, and a failed check is retried sooner. A successful update counts as a check.
- **Manual update:** the UI shows the running version and offers an update when a newer release exists, or when the check failed so an update can still be tried. Only one update runs at a time.
- The last update attempt is persisted, so it survives restarts.
- Running jobs are unaffected: they already loaded the old binary, and new jobs pick up the new one.

## Consequences

- The active binary can differ from the bundled one. The UI shows which version is active.
- Deleting the working copy resets to the bundled version on the next start.
- Updating and the release check need network access to GitHub. Without it, the current working copy keeps working and the update stays available.
