# 0007 — URL handling and playlists

## Context

A `watch?v=X&list=Y` URL downloads the whole playlist by default, and a pure playlist URL expands even with `--no-playlist`. Naming needs the uploader and title before downloading. Live streams would download indefinitely. Playlists are wanted, but as a choice of videos, each named like a single download, not as one opaque batch.

## Decision

- **Any `http(s)` URL yt-dlp supports** is accepted. YouTube is the tested target; other sites are best effort.
- **Probe first.** A flat probe classifies the URL as a video or a playlist (channel tabs included) without visiting each entry, and returns what naming (ADR 0006), the folder default (ADR 0009) and the picker need.
- **Unsupported,** with a clear message: live and upcoming streams, multi-part videos, and playlists with no video entries (empty, or listing only other lists, as a channel's root does).
- **Jobs are always single videos.** A playlist becomes one job per picked entry, created together in one request, all or none, and labelled with the playlist's title. A job whose own probe finds a playlist fails and asks for its videos to be picked.
- **The job's probe is authoritative.** Every job probes again rather than trusting the preview or reusing stored extraction data. Re-extraction costs a second or two but never uses stale download URLs, and the job path is the same whether or not a preview ran.
- **Preview:** the form probes a URL as it is entered, without taking a job slot or persisting anything. The preview only advises: since the job's probe decides, a missing or failed preview never blocks downloading a single video.
- **A playlist's listing** holds only video entries, each at most once.
- **Unavailable entries are never picked or queued.** The listing marks an entry unavailable when yt-dlp's data says it can't be downloaded, or when a job for it failed because the video needs sign-in.
- **Sign-in failures are remembered** by video id, together with a fingerprint of the contents of the cookies file the failing yt-dlp process ran with. A failure counts only while that file is unchanged, so adding, replacing or removing it offers the video again; a failure from a process that started before the file changed isn't remembered. A successful download forgets it. Only errors that say this one video needs an account count; YouTube's bot check refuses the server, not the video, and is never remembered.
- The site's thumbnails in the preview are loaded by the browser straight from the site. They are the only images the app shows that it doesn't serve itself; library thumbnails come from the files (ADR 0009).

## Consequences

- Invalid or unsupported URLs fail fast in the probe, showing yt-dlp's error.
- The job probe takes a concurrency slot (ADR 0008). Preview probes don't, and neither do checks of playlist-linked folders (ADR 0013), so typing URLs or checking playlists while downloads run can briefly spawn extra yt-dlp processes. That is acceptable for a single user.
- A playlist of N picked videos runs N probes and N downloads through the normal queue. Each one can be cancelled, retried and dismissed on its own.
- A large playlist's probe is one yt-dlp run of about a second.
- Which entries count as unavailable depends on what yt-dlp reports for them, so an entry it doesn't flag (an age-restricted video, for one) can still fail as a job. If it failed for want of sign-in, it fails once per cookies file rather than on every check.
- Recognising sign-in failures depends on yt-dlp's error wording. An unrecognised message is treated as an ordinary failure, so the video is offered again.
