# 0001 — Downloading with yt-dlp

## Context

The app needs a tool that downloads a YouTube video with machine-readable progress, supports cancellation and custom output paths, and runs headless in a container. Research (`docs/research/yt-dlp.md`) verified every goal with yt-dlp.

Two yt-dlp behaviours shape the design. Its own final move into the output directory is unsafe on a shared library: it silently skips when the target exists and replaces a file that appeared mid-download. And it expands `%(field)s` and `$VAR` in literal output-template text and doesn't sanitise it.

The form should stay simple while serving the common case. The playback targets are Plex on Apple TV and the browser. On Apple TV with Plex, AV1 and VP9 at 4K60 with Opus audio Direct Play in mp4, mkv and webm. AV1 is about half the size of VP9 at comparable quality.

## Decision

**yt-dlp is wrapped as a CLI**, spawned as a child process per job without a shell, behind a thin adapter (spawn plus a line parser). The probe (ADR 0007) and the download share one set of base arguments. Progress, part sizes, postprocessor events and the finished file's path are read from output templates the app defines.

**yt-dlp only writes into a per-job directory** inside the hidden work-in-progress directory (ADR 0004), under a fixed file name. No user text ever reaches an output template; the real name (ADR 0006) is applied afterwards.

**The app owns finalisation.** After a successful exit, the app checks whether the library already holds the video (ADR 0006), picks the final name in the job's folder (ADR 0006, 0009) and renames the file into place, on the same volume. This runs in the library's serial mutation queue (ADR 0009), so it can't race with other library changes. The job directory is then removed.

**Cancellation** kills the whole process group, because the one-file binary forks a child. It asks first and forces after a grace period. Cleanup waits until every stdio stream has closed, not just until the process exits.

**Cookies:** when a cookies file is configured, each process gets its own copy in `/config`, removed when the process ends. yt-dlp writes the jar back on exit, so a shared file would be rewritten concurrently, and a copy on the share would be readable by every SMB client. The original is never written.

**Format:**

- No format options in the form. Every download is the best available video plus audio, chosen by yt-dlp's default format sort (AV1 over VP9 over H.264, Opus audio), with no sort override. There is no audio-only mode.
- Separate streams are merged into mp4 by remuxing, never re-encoding.
- Metadata (including the source URL) and the cover are always embedded.
- No subtitles, no SponsorBlock.

## Consequences

- Tests drive the adapter with a fake process.
- No name reservation is needed, because the final name is chosen at move time.
- Forced kills can leak the one-file binary's unpack directory in the container's `/tmp`. Kills are forced only after the grace period, and `/tmp` is ephemeral.
- YouTube output is always mp4. When a site offers no separate streams, nothing is merged and the extension may differ, so the app takes the extension from the finished file and the library accepts all common media extensions.
- In-browser AV1 playback needs an AV1 decoder: Chrome, Firefox and Edge have one, Safari only on Apple devices with AV1 hardware. There is no special handling.
- The embedded source URL and cover make the library's source link and thumbnail work even for files renamed outside the app (ADR 0009).
