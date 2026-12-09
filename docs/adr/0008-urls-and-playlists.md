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
- **Name preview:** when a URL is pasted or typed, the form calls `POST /api/probe` (the same probe, debounced on the client, with older requests cancelled). It returns title, uploader, duration, id, the site's thumbnail URL, the inferred base name and the playlist/live verdict. The browser loads that thumbnail straight from the site. It is the only image the app shows that it doesn't serve itself; library thumbnails always come from the files (ADR 0010). The form uses them to show a preview, to **prefill** the name field with the inferred base name, and to show the `[<id>].mp4` suffix. A reset action restores the suggestion.
  - **A URL change always resets the name**, even if it was edited: the field is cleared as soon as the URL changes, and filled with the new suggestion when that URL's preview arrives. A name edited for one video is never carried over to another. If the preview fails, the field stays empty, which means "infer".
  - A preview response for a URL that is no longer in the field is ignored.
  - Edits made after the preview arrives are kept until the URL changes again.
  - Preview probes don't take job slots and aren't persisted.
  - A failed preview only shows a hint. Submitting is still allowed, and the job's own probe is authoritative: the job always probes again rather than trusting the preview, which keeps the job path the same whether or not a preview ran.

## Consequences

- Invalid or unsupported URLs fail fast in the probe, showing yt-dlp's `ERROR:` line.
- The job probe takes a concurrency slot (ADR 0009). Preview probes don't, so typing URLs while downloads run can briefly spawn extra yt-dlp processes. That is acceptable for a single user.
