# 0007 — URL handling and playlists

## Context

A `watch?v=X&list=Y` URL downloads the whole playlist by default, and a pure playlist URL expands even with `--no-playlist`. Naming needs the uploader and title before downloading. Live streams would download indefinitely. Playlists are wanted, but as a choice of videos, each named like a single download, not as one opaque batch.

## Decision

- **Any `http(s)` URL yt-dlp supports** is accepted. YouTube is the tested target; other sites are best effort.
- **Probe first.** A flat probe classifies the URL as a video or a playlist (channel tabs included) without visiting each entry, and returns what naming (ADR 0006), the folder default (ADR 0009) and the picker need.
- **Unsupported,** with a clear message: live and upcoming streams, multi-part videos, and playlists with no video entries (empty, or listing only other lists, as a channel's root does).
- **Jobs are always single videos.** A playlist becomes one job per picked entry, created together in one request, all or none, and labelled with the playlist's title. A job whose own probe finds a playlist fails and asks for its videos to be picked.
- **The job's probe is authoritative.** Every job probes again rather than trusting the preview or reusing stored extraction data. Re-extraction costs a second or two but never uses stale download URLs, and the job path is the same whether or not a preview ran.
- **Preview:** the form probes a URL as it is entered, without taking a job slot or persisting anything. The preview suggests the name and folder, reports a video already in the library, and lists a playlist's entries. A preview for a URL that is no longer in the field is ignored, and a failed preview doesn't block submitting a single video.
- **Nothing carries over between URLs.** Changing the URL resets the name, folder and picks, so an edit made for one video never applies to another.
- **Playlist entries** that are lists themselves, lack a usable URL, or repeat are dropped. Entries that can't be downloaded (private, deleted, members-only, live or upcoming) are shown with the reason but can't be picked. YouTube usually hides such entries already, so this is best effort.
- **A video opened from a playlist** is previewed as the video, with an offer to load the whole playlist. YouTube mixes are never offered: they are generated per viewer and effectively endless.
- The site's thumbnails in the preview are loaded by the browser straight from the site. They are the only images the app shows that it doesn't serve itself; library thumbnails come from the files (ADR 0009).

## Consequences

- Invalid or unsupported URLs fail fast in the probe, showing yt-dlp's error.
- The job probe takes a concurrency slot (ADR 0008). Preview probes don't, and neither do checks of playlist-linked folders (ADR 0013), so typing URLs or checking playlists while downloads run can briefly spawn extra yt-dlp processes. That is acceptable for a single user.
- A playlist of N picked videos runs N probes and N downloads through the normal queue. Each one can be cancelled, retried and dismissed on its own.
- A large playlist's probe is one yt-dlp run of about a second (`docs/research/yt-dlp.md`).
