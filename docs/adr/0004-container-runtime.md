# 0004 — Container image, runtime user and paths

## Context

The app is deployed in a LAN compose setup. Files must be written as a configurable user and group (`PUID`/`PGID`) so other services can use them. The real target is a CIFS share mounted with forced uid/gid and mode (`docs/research/library.md`), where writing requires running as the mount's uid.

## Decision

- **Base:** `node:26-alpine`, plus apk `ffmpeg`, `tini`, `setpriv` (util-linux's; BusyBox's applet lacks the flags below) and `bash` for the entrypoint, plus the pinned one-file `yt-dlp_musllinux` (checked against its release's `SHA2-256SUMS`) at `/opt/yt-dlp/yt-dlp` as a read-only baseline; the app runs and updates its own copy in `/config/bin/` (one-file is needed for self-update, ADR 0005). Multi-stage build: the web assets are built in a builder stage, and the runtime stage gets prod deps, `src/server`, `src/shared` and `dist/web`. `.dockerignore` excludes `test/` and `**/*.spec.*`, so no test code ships (ADR 0012).
- **Entrypoint** (`tini -- /entrypoint.sh`). If it isn't running as root (e.g. compose `user:` is set), it skips the PUID/PGID handling (steps 1–2 below, apart from applying `UMASK`) and runs node directly as the current user. As root:
  1. Read `PUID`/`PGID` and `UMASK` (default `002`). An unset or empty `PUID` defaults to the owner of `/downloads`, and `PGID` to its group (`stat`), so the app writes as whoever owns the mounted folder without any configuration. A detected uid or gid of `0` stops the start with a message saying to chown the folder or set `PUID`/`PGID`: Docker creates a missing bind-mount source as root, and an unmounted `/downloads` is the image's own, root-owned directory. Explicit values, `0` included, are used as given. The chosen identity and where it came from are printed to the container output. All values are then checked to be numeric.
  2. `chown` **only** `/config` to `PUID:PGID`, and only the entries that don't already have that owner, so a large thumbnail cache doesn't slow every start. Never chown `/downloads`, since it is user data and may be a share.
  3. `exec setpriv --reuid=$PUID --regid=$PGID --clear-groups --inh-caps=-all node src/server/main.ts`. `setpriv` drops to any numeric uid/gid without creating users, so no gosu or su-exec is needed.
- **Why Alpine:** Debian's `ffmpeg` package pulls in about 450 MB of desktop dependencies (LLVM, Mesa, speech synthesis), while Alpine's adds about 140 MB and still decodes AV1 (dav1d), VP9, H.264, HEVC and the cover image formats. The image is about 0.5 GB instead of 1.1 GB. A working yt-dlp copy left in `/config` by a glibc-based image can't run on musl; it reports no version, so the bundled one replaces it on start (ADR 0005).
- tini is PID 1, so orphaned yt-dlp/ffmpeg children are reaped.
- **Reverse proxy under a path prefix** (e.g. `/yt-dl/`): supported without configuration. The built UI loads its assets with relative URLs (Vite `base: './'`), the client calls `api/…` relative to the page, and the server hands out relative thumbnail URLs. The proxy must strip the prefix, and the page must be opened with its trailing slash (`/yt-dl/`) so relative URLs resolve under it.
- Arguments to the container replace the default command (`node src/server/main.ts`) and run with the same identity; `compose.dev.yaml` uses this for `node --watch`.
- `HEALTHCHECK` calls `GET /api/jobs` with Node's `fetch`, since the image has no curl.
- Only the server's runtime dependencies (Hono, the API-contract packages of ADR 0018 and the logging packages of ADR 0019) are installed in the image. Everything else the web build bundles is a dev dependency; its only code from a runtime dependency is Hono's typed client (`hono/client`).
- **Fixed paths:**
  - `/downloads`: output and library root; temp lives in `/downloads/.incomplete/`.
  - `/config`: `yt-dl.db`, `thumbs/`, `bin/yt-dlp` (the working copy, ADR 0005), `logs/` (the server log, ADR 0019), optional `cookies.txt`, and the yt-dlp cache (`XDG_CACHE_HOME=/config/cache`).
- **Env:** `PUID`, `PGID` (default: the owner and group of `/downloads`), `UMASK`, `PORT` (default `8080`), `MAX_CONCURRENT` (default `3`, ADR 0009). The image sets `NODE_ENV=production`; `compose.dev.yaml` sets `development`, which turns on debug logging (ADR 0019). `DOWNLOADS_DIR`, `CONFIG_DIR` and `YTDLP_BUNDLED` (the baseline binary) exist for dev and tests (ADR 0002) and aren't meant to be changed in the container.
- tini forwards `docker stop`'s SIGTERM to node, which kills the yt-dlp process groups before exiting (ADR 0009).
- `HOME=/config` for the runtime user, since there is no passwd entry for an arbitrary uid.

## Consequences

- Works with any uid/gid without creating users.
- In the common case, a folder owned by the deployer's own user, no `PUID`/`PGID` is needed. A folder owned by root has to be fixed or overridden before the app starts. Under rootless Docker, rootless Podman and Docker Desktop, the host user is root inside the container, so the deployer's own folder is refused there and `PUID=0`/`PGID=0` is the right setting; the refusal message and the README say so.
- On the CIFS share, ownership and mode are forced by the mount, so umask has no effect there. It only matters for local volumes.
- `/downloads` must be writable by `PUID:PGID`. Detection makes that the default; when the ids are set explicitly, it is the deployer's job, and the README says so.
