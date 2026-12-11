# Research: library (browsing the download directory)

Date: 2026-12-09. Tested on a dedicated test directory on the share (no other path on it was touched), in containers running as the mount's `<uid>:<gid>`. All test files were removed afterwards.

## The share

`//nas/media` is mounted via CIFS with `uid=<uid>,forceuid,gid=<gid>,forcegid,nounix,file_mode=0755,dir_mode=0755,mapposix`.

- **Ownership and mode are forced by the mount.** Every file shows as `<uid>:<gid> 0755`, and `chmod`/`umask` have no effect. The process must still run as `<uid>` to _write_ (dir mode 0755 owned by `<uid>`), so running as the mount's uid (detected from `/downloads`, or set with `PUID`/`PGID`) is what makes the app work. umask only matters for non-CIFS volumes.
- **Reserved characters** (`: ? * < > | "`) round-trip through this client thanks to `mapposix`. How they look to other clients of the server (e.g. Plex, Windows) depends on the server's mapping, which was not tested. → ADR 0006: the app's sanitiser replaces them with full-width look-alikes.

## Detecting changes

`fs.watch(dir, { recursive: true })` (Node 26) in one container, with changes made from a second container on the same host mount:

- create, rename, delete, subdirectory create/delete and mtime change all produced events within ~1 s.
- **Not tested:** changes made on the server itself or by another SMB client. Linux CIFS doesn't turn SMB change notifications into inotify events, so those are expected to be **missed**.

→ The watcher can't be trusted as the only mechanism, so a rescan is needed anyway.

**Rescan cost:** readdir + stat of 1,000 files in a directory on the share took 132–161 ms (3 runs).

→ ADR 0009: no watcher and no periodic rescan. The library rescans on startup and whenever the Library is opened.

## Dates

- `stat.birthtime` on the share is the real SMB creation time. It survived `touch -d 2020-01-01`, which changed only mtime and ctime. → "created date" can use `birthtime`, with a fallback to `mtime` when `birthtime` is 0 (filesystems without it).

## Thumbnails

- `ffmpeg -ss <10% of duration> -i <file> -frames:v 1 -vf scale=480:-2 thumb.jpg` took **0.13 s** for a 100 MB, 10-minute 720p MP4 read from the share, giving a ~13 KB JPEG. `ffprobe` gives the duration.
- This works for any video file, including ones the app didn't download.
- Files downloaded with `--embed-thumbnail` carry the YouTube thumbnail as an attached picture. Extracting it takes about 0.07 s and is preferred over a frame (ADR 0009). Audio without a cover gets a placeholder.

## Index store

- `node:sqlite` (`DatabaseSync`) works in Node 26 with no flag, no warning and no native build step. Preferred over `better-sqlite3`.
- The index belongs in `/config` (local volume), not on the share. SQLite on SMB is a known locking hazard.
