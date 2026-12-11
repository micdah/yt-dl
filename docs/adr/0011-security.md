# 0011 — Security posture

## Context

A single-user app on a trusted LAN that spawns processes with user input and renames or deletes files on a share holding real data.

## Decision

- **No authentication.** LAN only. The README warns against exposing it to the internet; put it behind a reverse proxy with auth if needed.
- **Process spawning:**
  - `spawn` with an argument array, never a shell;
  - the URL must parse as `http:`/`https:` and is passed after `--`;
  - user input never becomes a yt-dlp option;
  - custom names go through the ADR 0007 sanitiser and are only ever placed in `-o`.
- **File operations** (library rename, move, delete, stream, thumbnail) take a **base name** and an optional **folder name** (ADR 0015); folder operations take a folder name. A folder name is rejected if it:
  - contains `/`, `\` or NUL;
  - is `.` or `..`;
  - starts with `.`;
  - resolves to a symlink or anything but a directory (`lstat`);
  - has a resolved path whose parent isn't `/downloads`.

  A file name is rejected by the same rules, except that it must resolve to a regular file, and its parent must be `/downloads` or the validated folder.
- `/downloads` is never exposed via generic static serving, which follows symlinks and serves dotfiles such as `.incomplete/*`. Only the validated media route serves it.
- `/config` contents (DB, cookies, thumbnails dir, logs) are never served except through the thumbnail endpoint, which uses derived keys, and `GET /api/logs`, which returns parsed log entries and takes no path (ADR 0019).
- The log never holds cookies or request headers. It does hold URLs, file and folder names, and yt-dlp's and ffprobe's error output, and SQL statements with their values, so whatever the database stores: every statement in development, failed ones always (ADR 0019).
- The OpenAPI document (`/api/openapi.json`) and its Swagger UI page (`/api/docs`) are unauthenticated like the rest. The page loads Swagger UI's script and stylesheet from jsDelivr, pinned to one version; nothing else in the app loads code from another site.
- Every request body, path and query parameter is validated against its schema before a handler runs (ADR 0018).
- JSON bodies are capped at a small size limit (16 KiB). The one exception is the batch endpoint that queues a playlist's picked videos: up to 1000 URLs with names, capped at 512 KiB. Its playlist title, copied onto every job, is cut to 300 characters.

## Consequences

- The path checks live in one module (a folder helper and a file helper) used by every file and folder endpoint, and are unit-tested with traversal, nesting and symlink cases. Checking a folder for new videos (ADR 0016) touches no path itself: it accepts only a name from the folder listing, and its downloads go through finalise like any other.
