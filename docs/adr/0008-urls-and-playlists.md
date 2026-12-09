# 0008 — URL handling and playlists

## Context
A `watch?v=X&list=Y` URL downloads the whole playlist by default. A pure playlist URL expands even with `--no-playlist`. The app needs uploader and title for naming before downloading. Live streams would download indefinitely.

## Decision
- Accept any `http(s)` URL yt-dlp supports. YouTube is the tested target; other sites are best effort.
- Every job starts with a **probe**: shared base args (ADR 0001) plus `--flat-playlist -J -- <url>`. The job fails with a clear message if:
  - `_type` is `playlist` or `multi_video`: "Playlists aren't supported — paste a single video link";
  - `live_status` is `is_live` or `is_upcoming`: "Live streams aren't supported".
- Otherwise the probe gives `id`, `title`, `uploader`/`channel` and `webpage_url`, which feed naming (ADR 0007) and the library's source URL.
- The download is a separate yt-dlp invocation with the URL. Re-extraction costs a second or two but avoids stale `--load-info-json` URLs for queued jobs.
- Whether the form previews the inferred name before submitting (a `POST /api/probe` reusing the same probe) is decided in design.

## Consequences
- Invalid or unsupported URLs fail fast in the probe, showing yt-dlp's `ERROR:` line.
- The probe takes a concurrency slot (ADR 0009).
