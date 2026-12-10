# 0008 — URL handling and playlists

## Context

A `watch?v=X&list=Y` URL downloads the whole playlist by default. A pure playlist URL expands even with `--no-playlist`. The app needs uploader and title for naming before downloading. Live streams would download indefinitely. Playlists are wanted, but as a choice of videos, each named like a single download, not as one opaque batch.

## Decision

- Accept any `http(s)` URL yt-dlp supports. YouTube is the tested target; other sites are best effort.
- **Probe:** shared base args (ADR 0001) plus `--flat-playlist -J -- <url>`. The answer is one of two kinds:
  - **video:** `id`, `title`, `uploader`/`channel`, `duration`, `thumbnail` and `webpage_url`, which feed naming (ADR 0007) and the library's source URL.
  - **playlist** (`_type: "playlist"`, including channel tabs such as `@name/videos`): the playlist's `id`, `title`, `uploader`/`channel` and its `entries`. Each entry gives `id`, `url`, `title`, `duration`, `uploader`/`channel`, `thumbnails`, `live_status` and `availability` without visiting the video.
- **Unsupported**, with a clear message: `multi_video`; a video whose `live_status` is `is_live` or `is_upcoming` ("Live streams aren't supported"); and a playlist with no video entries, either empty or listing only other lists (a channel's root URL lists its tabs).
- **Playlist entries:**
  - Entries that are lists themselves (`_type: "playlist"`, or an `ie_key` ending in `Tab` or `Playlist`) or have no `http(s)` URL to create a job from are dropped, and duplicates are dropped by id.
  - The uploader is the entry's `uploader`, else its `channel`, else the playlist's `uploader`, else its `channel`. Channel tabs list entries without an uploader of their own.
  - The thumbnail is the last (largest) of `thumbnails`, else `thumbnail`.
  - An entry is **unavailable**, with a reason, when `live_status` is `is_live` or `is_upcoming`, `availability` is `private`, `premium_only`, `subscriber_only` or `needs_auth`, or the title is `[Private video]` or `[Deleted video]`. YouTube usually hides private and deleted videos from playlists altogether, so these rules are best effort.
- **Jobs are always single videos.** A playlist becomes one job per picked entry, with the entry's URL, created together through the batch endpoint (`POST /api/jobs/batch`, ADR 0011) and labelled with the playlist's title. The download is a separate yt-dlp invocation with the URL. Re-extraction costs a second or two but avoids stale `--load-info-json` URLs for queued jobs. A job whose own probe returns a playlist fails with "This is a playlist — pick its videos in the form."
- **Name preview:** when a URL is pasted or typed, the form calls `POST /api/probe` (the same probe, debounced on the client, with older requests cancelled). Preview probes don't take job slots and aren't persisted. A preview response for a URL that is no longer in the field is ignored.
  - **A URL change always resets the form:** the name and folder fields, or the playlist's picks, edited names and folders, are cleared as soon as the URL changes. A name or folder edited for one video is never carried over to another.
  - **Video:** the response has title, uploader, duration, id, the site's thumbnail URL, the inferred base name, the suggested folder (the uploader's, ADR 0015), and the library file that already holds this video, if any (ADR 0007). The form shows a preview, **prefills** the name field with the inferred base name and shows the `[<id>].mp4` suffix. A reset action restores the suggestion, and edits made after the preview arrives are kept until the URL changes. If the video is already in the library, the form says so and doesn't offer the download.
  - **Playlist:** the response has the playlist's title, uploader, whether a folder can be linked to it (`linkable`) and the suggested folder (ADR 0016) and, per entry, the same fields as for a video plus the unavailable reason. The batch's folder field and the per-video folders are described in ADR 0015. The form shows the **playlist picker** instead of the name field (docs/design/README.md). New videos start ticked, up to one batch (the first 1000); videos already in the library and unavailable ones are shown but can't be picked. Each name can be edited, and, as for a single video, a custom name is sent only when it differs from the suggestion. A name the server would reject (only dots) is flagged on its row and blocks the download.
  - **Video opened from a playlist:** a YouTube `watch?v=…&list=…` (or `youtu.be/…?list=…`) URL is previewed as the video, with an offer to load the whole playlist, which replaces the URL with `https://www.youtube.com/playlist?list=<id>`. Mixes (`list=RD…`) are not offered: they are generated per viewer and effectively endless.
  - The site's thumbnail URLs are loaded by the browser straight from the site. They are the only images the app shows that it doesn't serve itself; library thumbnails always come from the files (ADR 0010).
  - A failed preview only shows a hint. Submitting a single video is still allowed, and the job's own probe is authoritative: the job always probes again rather than trusting the preview, which keeps the job path the same whether or not a preview ran.

## Consequences

- Invalid or unsupported URLs fail fast in the probe, showing yt-dlp's `ERROR:` line.
- The job probe takes a concurrency slot (ADR 0009). Preview probes don't, so typing URLs while downloads run can briefly spawn extra yt-dlp processes. That is acceptable for a single user.
- A playlist of N picked videos runs N probes and N downloads through the normal queue. Each one can be cancelled, retried and dismissed on its own.
- A large playlist's probe is one yt-dlp run; an 84-video playlist took about a second (docs/research/yt-dlp.md).
