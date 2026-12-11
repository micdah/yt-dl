# 0010 — Security posture

## Context

A single-user app on a trusted LAN that spawns processes with user input and renames or deletes files on a share holding real data.

## Decision

- **No authentication.** LAN only. The README warns against exposing it to the internet; put it behind a reverse proxy with auth if needed. The API document and its viewer are unauthenticated like the rest.
- **Process spawning:**
  - processes are spawned with an argument array, never through a shell;
  - the URL must parse as `http:` or `https:` and is passed after `--`;
  - user input never becomes a yt-dlp option or reaches an output template; names are applied by the app after the download (ADR 0001, 0006).
- **Paths:** file operations take a file name and an optional folder name (ADR 0009); folder operations take a folder name. A folder name is rejected if it:
  - contains `/`, `\` or NUL;
  - is `.` or `..`, or starts with `.`;
  - resolves to a symlink or anything but a directory;
  - resolves to a path whose parent isn't `/downloads`.

  A file name is rejected by the same rules, except that it must resolve to a regular file whose parent is `/downloads` or the validated folder. A name that fails is reported as not found.
- **Nothing is served statically from `/downloads` or `/config`.** Generic static serving follows symlinks and serves dotfiles such as work in progress. Media is served only by the validated media route, thumbnails by derived keys, and the log only as parsed entries through a route that takes no path.
- **Input validation:** every request body, path and query parameter is validated against its schema before a handler runs (ADR 0015). Request bodies are capped at a small size; the batch endpoint for a playlist's picks has a larger cap, and text copied onto every job is bounded.
- **Third-party code:** only the API viewer page loads code from another site, pinned to one version. Nothing else in the app does.
- **The log** never holds cookies or request headers. It does hold URLs, file and folder names, yt-dlp's and ffprobe's error output, and SQL statements with their values, so whatever the database stores (ADR 0016).

## Consequences

- The path checks live in one module used by every file and folder endpoint, and are unit-tested with traversal, nesting and symlink cases. Operations that only take a name from the app's own listings, such as checking a linked folder (ADR 0013), go through the same finalise as any download.
