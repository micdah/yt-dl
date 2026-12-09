# 0004 — Container image, runtime user and paths

## Context

The app is deployed in a LAN compose setup. Files must be written as a configurable user and group (`PUID`/`PGID`) so other services can use them. The real target is a CIFS share mounted with forced uid/gid and mode (`docs/research/library.md`), where writing requires running as the mount's uid.

## Decision

- **Base:** `node:26-slim` (Debian trixie), plus apt `ffmpeg` and `tini`, plus the pinned one-file `yt-dlp_linux` (sha256 verified) at `/opt/yt-dlp/yt-dlp` as a read-only baseline; the app runs and updates its own copy in `/config/bin/` (one-file is needed for self-update, ADR 0005). Multi-stage build: the web assets are built in a builder stage, and the runtime stage gets prod deps, `src/server`, `src/shared` and `dist/web`. `.dockerignore` excludes `test/` and `**/*.spec.*`, so no test code ships (ADR 0012).
- **Entrypoint** (`tini -- /entrypoint.sh`). If it isn't running as root (e.g. compose `user:` is set), it skips steps 1–2 and execs node directly as the current user. As root:
  1. Read `PUID`/`PGID` (default `1000`) and `UMASK` (default `002`), and validate that they are numeric.
  2. `chown` **only** `/config` to `PUID:PGID`. Never chown `/downloads`, since it is user data and may be a share.
  3. `exec setpriv --reuid=$PUID --regid=$PGID --clear-groups --inh-caps=-all node src/server/main.ts`. `setpriv` ships with the base image, so no gosu or su-exec is needed.
- tini is PID 1, so orphaned yt-dlp/ffmpeg children are reaped.
- **Fixed paths:**
  - `/downloads`: output and library root; temp lives in `/downloads/.incomplete/`.
  - `/config`: `yt-dl.db`, `thumbs/`, `bin/yt-dlp` (the working copy, ADR 0005), optional `cookies.txt`, and the yt-dlp cache (`XDG_CACHE_HOME=/config/cache`).
- **Env:** `PUID`, `PGID`, `UMASK`, `PORT` (default `8080`), `MAX_CONCURRENT` (default `3`, ADR 0009). `DOWNLOADS_DIR`, `CONFIG_DIR` and `YTDLP_BUNDLED` (the baseline binary) exist for dev and tests (ADR 0002) and aren't meant to be changed in the container.
- tini forwards `docker stop`'s SIGTERM to node, which kills the yt-dlp process groups before exiting (ADR 0009).
- `HOME=/config` for the runtime user, since there is no passwd entry for an arbitrary uid.

## Consequences

- Works with any uid/gid without creating users.
- On the CIFS share, ownership and mode are forced by the mount, so umask has no effect there. It only matters for local volumes.
- `/downloads` must be writable by `PUID:PGID`. That is the deployer's job, and the README says so.
