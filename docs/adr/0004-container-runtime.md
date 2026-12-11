# 0004 — Container image, runtime user and paths

## Context

The app is deployed in a LAN compose setup. Files must be written as a user and group other services can use, which is usually whoever owns the media folder; setup should need no configuration in that case. The real target is a CIFS share mounted with forced uid/gid and mode (`docs/research/library.md`), where writing requires running as the mount's uid. Users may also put the app behind a reverse proxy under a path prefix.

## Decision

- **Alpine base.** Debian's ffmpeg pulls in hundreds of megabytes of desktop dependencies, while Alpine's is a fraction of that and still decodes every codec and cover format the app meets. The image is about half the size.
- **yt-dlp** ships in the image as a pinned, checksum-verified one-file binary, used as the read-only baseline for ADR 0005.
- **Runtime identity:** the app runs as the owner and group of `/downloads` by default, so it writes as whoever owns the mounted folder. `PUID` and `PGID` override either one, and explicit values, root included, are used as given. The chosen identity and where it came from are printed at start.
- **A detected root owner is refused** with a message explaining the fix (chown the folder, or set `PUID`/`PGID`). Docker creates a missing bind-mount source as root, and an unmounted `/downloads` is the image's own root-owned directory, so a detected root almost always means a mistake.
- **Dropping privileges:** the entrypoint starts as root, takes ownership of `/config` only, then drops to the runtime identity with `setpriv`, which switches to any numeric uid/gid without creating users. `/downloads` is never chowned: it is user data and may be a share. When the container is already started as a non-root user, the entrypoint skips the identity handling and runs as that user.
- **tini is PID 1**, so orphaned yt-dlp and ffmpeg children are reaped and `docker stop` reaches the server, which stops its jobs before exiting (ADR 0008).
- **Two fixed volumes:** `/downloads` holds the library and, in a hidden directory, work in progress, so finishing a download is a rename on one volume. `/config` holds everything else the app keeps: the database, caches, the working yt-dlp copy, cookies and logs. `/config` belongs on a local disk.
- **Path-prefix agnostic.** Every URL the app serves or calls is relative to the page, so it runs under any prefix without configuration. The proxy strips the prefix, and the page is opened with its trailing slash.
- **Only production code ships.** The web app is built in a builder stage. The runtime stage gets the server's production dependencies, the server and shared code and the built web assets, and no test code (ADR 0011).
- **Configuration** is through environment variables (identity, umask, port, concurrency), listed in the README. The image runs in production mode, while the dev compose file selects development, which turns on debug logging (ADR 0016). The path overrides of ADR 0002 are for development and tests, not for the container.

## Consequences

- Works with any uid/gid without creating users.
- On the CIFS share, ownership and mode are forced by the mount, so umask only matters for local volumes.
- In the common case, a folder owned by the deployer's own user, nothing needs configuring. A folder owned by root has to be fixed or overridden before the app starts.
- Under rootless Docker, rootless Podman and Docker Desktop, the host user is root inside the container, so the deployer's own folder is refused there and running as root is the right setting. The refusal message and the README say so.
- With explicit ids, making `/downloads` writable by them is the deployer's job, and the README says so.
- Anything that builds a URL, on the server or in the web app, must keep it relative.
