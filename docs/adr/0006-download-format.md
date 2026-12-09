# 0006 — Download format and post-processing

## Context
Keep the form simple while serving the common cases. Playback target is Plex on Apple TV plus in-browser playback from the library. Verified by the user: AV1 and VP9 at 4K60 with Opus audio, in mp4, mkv and webm, all **Direct Play** on Apple TV + Plex. AV1 is about half the size of VP9 at comparable quality (`docs/research/yt-dlp.md`).

## Decision
- The form has a **Video / Audio** toggle (default Video). There are no other quality options.
- **Video:** `-f 'bv*+ba/b'` with yt-dlp's **default format sorting** (prefers AV1 > VP9 > H.264, Opus audio), plus `--merge-output-format mp4` (remux only, no re-encode). No `-S` override.
- **Audio:** `-f 'ba[ext=m4a]/ba' -x --audio-format m4a`. AAC streams are taken as-is, and others are converted to m4a.
- **Always:** `--embed-metadata` (title, artist = uploader, date, description, `comment` = source URL) and `--embed-thumbnail` (cover art in mp4/m4a).
- No subtitles, no SponsorBlock.

## Consequences
- YouTube output is `.mp4` or `.m4a`. If the `b` fallback is used (no separate streams, which is common on other sites), no merge happens and the extension may differ. The app takes the extension from the actual file (ADR 0007), and the library accepts all common media extensions.
- In-browser playback of AV1 needs AV1 decode: Chrome, Firefox and Edge are fine; Safari only on Apple devices with AV1 hardware. No special handling.
- The embedded source URL and cover make the library's source link and thumbnail work even for files renamed outside the app (ADR 0010).
