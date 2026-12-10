# yt-dl

A small self-hosted web app around [yt-dlp](https://github.com/yt-dlp/yt-dlp): paste a video link, get the best available video and audio as an MP4 in a folder you choose, and browse that folder as a gallery.

- **Downloads run on the server.** Close or reload the tab; nothing is lost. Several can run at once, and each can be cancelled, which also removes its temporary files.
- **Playlists.** Paste a playlist link to see its videos, pick which to download and rename any of them.
- **Good file names.** Names are suggested as `Uploader - Title [video-id].mp4` and can be edited before downloading.
- **Folders.** Each download goes into a folder named after its uploader, or one you pick. In the Library, browse by folder, move files between folders (several at once, or by dragging them onto a folder), and create, rename or delete folders.
- **No duplicates.** A video that is already in the download folder, under any name and in any folder, is skipped instead of downloaded again.
- **Library.** A gallery of every media file in the download folder, including files put there by other apps. It has thumbnails, search, sorting, playback in the browser, download to the device, rename and delete.
- **yt-dlp stays current.** It updates itself on every start, and the UI offers an update when a newer release is out.

## Features

**Paste a link, press Download.** You see what you're getting before you start, and the folder and file name are filled in for you, ready to tweak. Downloads run on the server with live progress, several at a time, and keep going after you close the tab.

![Downloads: a pasted link shows the video's title, a suggested folder and file name, above downloads in progress](docs/screenshots/downloads.png)

**Whole playlists, your pick.** Paste a playlist and tick the videos you want. The ones you already have are greyed out and skipped, so filling in a series never leaves duplicates. The playlist goes into one folder, and any video can be renamed or sent to a folder of its own before it downloads.

![Playlist: a pasted playlist lists its videos to pick from, with one being renamed and given its own folder, and those already downloaded or private greyed out](docs/screenshots/playlist.jpg)

**Your folder as a gallery.** Every video in the download folder shows up with a thumbnail, including ones that didn't come from the app. Browse by folder, search, sort, rename, move and delete from the browser.

![Library: a folder column beside a gallery of the download folder with thumbnails, durations, search and sorting](docs/screenshots/library.jpg)

**Watch it right there.** Play any file in the browser or save it to your device. The video's codec, resolution and file details are one click away.

![Player: a library video opened in the player, with its codec, resolution and file details expanded](docs/screenshots/player.jpg)

> **LAN only.** There is no login. Don't expose it to the internet; put it behind a reverse proxy with authentication if you need remote access.

## Running it

```yaml
services:
  yt-dl:
    image: ghcr.io/micdah/yt-dl:latest # or build: . for a local build
    restart: unless-stopped
    ports:
      - "8080:8080"
    environment:
      PUID: "1000" # files are written as this user…
      PGID: "1000" # …and group
    volumes:
      - /path/to/media:/downloads
      - yt-dl-config:/config

volumes:
  yt-dl-config:
```

Or with plain Docker:

```sh
docker run -d -p 8080:8080 -e PUID=1000 -e PGID=1000 \
  -v /path/to/media:/downloads -v yt-dl-config:/config ghcr.io/micdah/yt-dl:latest
```

Images are `linux/amd64`, published by builds of `master`, and tagged `latest` and `<version>` (e.g. `0.1.42`). To build your own, run `docker build -t yt-dl .` in a checkout.

### Volumes

| Path         | Contents                                                                                                                                                                   |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/downloads` | Finished downloads and the library. Must be writable by `PUID:PGID`. Work in progress lives in `/downloads/.incomplete/` and is cleared on start.                          |
| `/config`    | Database, thumbnail cache, the working yt-dlp binary (`bin/yt-dlp`) and its cache. Owned by `PUID:PGID` (the container fixes ownership on start). Keep it on a local disk. |

To download age-restricted or members-only videos, put a Netscape-format `cookies.txt` in `/config`.

### Environment

| Variable         | Default | Meaning                                                                                          |
| ---------------- | ------- | ------------------------------------------------------------------------------------------------ |
| `PUID`, `PGID`   | `1000`  | User and group the app runs as, and so the owner of new files.                                   |
| `UMASK`          | `002`   | Permission mask for new files. Has no effect on CIFS/SMB mounts, where the mount options decide. |
| `PORT`           | `8080`  | HTTP port inside the container.                                                                  |
| `MAX_CONCURRENT` | `3`     | Downloads running at once; more wait in a queue.                                                 |

### Behind a reverse proxy

The app works under a path prefix. The proxy must strip the prefix, and the page needs its trailing slash, because all URLs are relative to it. For nginx:

```nginx
location = /yt-dl { return 301 /yt-dl/; }
location /yt-dl/ {
  proxy_pass http://yt-dl:8080/;   # the trailing slash strips /yt-dl/
}
```

### Network shares

`/downloads` may be an SMB/CIFS mount. Ownership and modes are then set by the mount options (`uid`, `gid`, `file_mode`), but the container still has to run as a user the mount lets write, so set `PUID`/`PGID` to match. Changes made by other machines on the share show up the next time the Library is opened or refreshed.

## Development

Needs Node 26. yt-dlp and ffmpeg are only needed for the real server, which runs in a container.

```sh
npm install
npm run dev:mock    # UI only, against an in-memory simulation of the server
npm test            # all tests, no network needed
npm run check       # Biome lint/format check + TypeScript
npm run format      # apply Biome fixes

# Real server in a container (reloads on source changes) + UI with hot reload.
# .dev/ holds its downloads and config; create it first so it is owned by you.
mkdir -p .dev/downloads .dev/config
PUID=$(id -u) PGID=$(id -g) docker compose -f compose.dev.yaml up --build   # /api on :8080
npm run dev                                                                  # UI on :5173
```

`test/smoke/smoke.sh` builds the image and downloads a short public video in a throwaway container, to check the whole chain against the real YouTube. `--skip-download` stops after checking that the server starts and serves relative asset URLs.

Pull requests run `npm run check`, `npm test` and the smoke script, and render the screenshots, linked from the `screenshots` job's summary; see [ADR 0013](docs/adr/0013-ci-and-releases.md).

### Screenshots

The screenshots above are generated from the UI running against the mock API, on a fixed clock, so they come out the same on every run. The mock's thumbnails come from [picsum.photos](https://picsum.photos), so this needs network access. Regenerate them whenever a change alters what they show, and commit the new images with that change:

```sh
npx playwright install chromium   # once; or set CHROMIUM_PATH to an installed Chromium
npm run screenshots               # writes the images to docs/screenshots/
```

## License

Copyright (C) 2026 Michael Dahl

This program is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. See [`LICENSE`](LICENSE).

If you run a modified version as a network service, the AGPL requires you to offer its source to its users. The **Source code** link in the app's header does that, as long as `repository.url` in `package.json` points at your version.

### Third-party software

The container image bundles [yt-dlp](https://github.com/yt-dlp/yt-dlp) (Unlicense) and Alpine Linux packages, including [FFmpeg](https://ffmpeg.org) (GPL). Their sources are available from those projects.

### Responsible use

This tool downloads whatever a link points to. Only download content you have the right to, and respect the terms of the sites you download from.

## Documentation

- [`docs/adr/`](docs/adr/): architecture decision records, the source of truth for how and why things work.
- [`docs/design/api.md`](docs/design/api.md): the HTTP API.
- [`docs/design/README.md`](docs/design/README.md): UI design decisions.
- [`docs/research/`](docs/research/): yt-dlp and file-share findings behind the decisions.
