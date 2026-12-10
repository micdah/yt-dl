# 0001 — yt-dlp as the download engine

## Context

The app needs a tool that downloads a YouTube video with machine-readable progress, supports cancellation and custom output paths, and runs headless in a container. Research (`docs/research/yt-dlp.md`) verified every goal with yt-dlp 2026.12.06.

yt-dlp's own final move into the output dir is unsafe here. It silently skips when the target exists, and replaces a file that appeared mid-download.

## Decision

Wrap the yt-dlp CLI, spawned as a child process per job (no shell).

**Shared base args** (one function, used by both the probe (ADR 0008) and the download):

- `--js-runtimes node --no-playlist --no-colors`.
- `--cookies <per-job copy>` if `/config/cookies.txt` exists. yt-dlp writes the cookie jar back on exit, so each process gets its own copy in `/config/tmp/` (never on the share, which every SMB client can read), removed when the process closes. The original is never written.

**Download args:**

- `--newline --progress`. `--progress` is needed because `--print` implies `--quiet`.
- `--progress-template 'download:P %(info.format_id)s %(progress)j'`: JSON progress on stdout, tagged per format.
- `--progress-template 'postprocess:PP %(progress.status)s %(progress.postprocessor)s'`: postprocessor events on stderr.
- `--print 'before_dl:FORMATS %(requested_formats.:.{format_id,filesize,filesize_approx})j'`: part sizes. The list is empty for single-format downloads.
- `--print 'after_move:FINAL %(filepath)s'`: path of the finished file.
- `-P /downloads/.incomplete/<jobId>`: yt-dlp's **home and temp are both the job dir**, so yt-dlp never writes into `/downloads` itself.
- `-o 'media.%(ext)s'`: a fixed name inside the job dir. The real name (ADR 0007) is applied by the finalise move, so no user text ever reaches the template, where yt-dlp would expand `%(field)s` and `$VAR`.
- `--` before the URL.

**Finalise (app-owned):** on exit 0, check whether `/downloads` already holds this video id, in the root or any folder; if so, discard the download and end the job as `skipped` (one copy per video, ADR 0007). Otherwise resolve the job's folder, creating it when missing (ADR 0015), take the extension from `FINAL` and pick the final name in that folder, applying collision suffixing (ADR 0007). Then `rename` from the job dir into the folder (same volume). This step runs inside the library's serial mutation queue (ADR 0010), so the existence check and the rename can't race with library rename, move, delete, folder changes or rescan. Then `rm -rf` the job dir.

**Cancel:**

- Start the process with `detached: true`, then `SIGTERM` the process group (the PyInstaller binary forks a child).
- After 10 s, escalate to `SIGKILL`, ignoring `ESRCH`.
- Clean up (`rm -rf` the job dir) on the child's `close` event, once all stdio has closed, not on `exit`.

## Consequences

- yt-dlp sits behind a thin adapter (`spawn` plus a line parser), so tests can use a fake process.
- No name reservation is needed, because the final name is chosen at move time.
- SIGKILL leaks a `/tmp/_MEI*` dir from the one-file binary. That only happens on escalation, and `/tmp` is container-ephemeral.
