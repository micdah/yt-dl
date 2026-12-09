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
- **File operations** (library rename, delete, stream, thumbnail) take a **base name only**. A name is rejected if it:
  - contains `/`, `\` or NUL;
  - is `.` or `..`;
  - starts with `.`;
  - resolves to a symlink or a non-regular file (`lstat`);
  - has a resolved path whose parent isn't `/downloads`.
- `/downloads` is never exposed via generic static serving, which follows symlinks and serves dotfiles such as `.incomplete/*`. Only the validated media route serves it.
- `/config` contents (DB, cookies, thumbnails dir) are never served except through the thumbnail endpoint, which uses derived keys.
- JSON bodies are capped at a small size limit (16 KiB). The one exception is the batch endpoint that queues a playlist's picked videos: up to 1000 URLs with names, capped at 512 KiB. Its playlist title, copied onto every job, is cut to 300 characters.

## Consequences

- The path checks live in one helper used by every file endpoint and are unit-tested with traversal and symlink cases.
