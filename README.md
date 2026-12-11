<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/logo-dark.svg">
    <img src="docs/readme/logo-light.svg" alt="yt-dl" width="318" height="110">
  </picture>
</p>

<h3 align="center">Paste a link. Keep the video.</h3>

<p align="center">
  A self-hosted web app around <a href="https://github.com/yt-dlp/yt-dlp">yt-dlp</a>. It saves the best video and audio as a tidy MP4 in a folder you choose, then turns that folder into a gallery you can browse and watch from any browser on your network.
</p>

<p align="center">
  <a href="https://github.com/micdah/yt-dl/actions/workflows/build.yml"><img src="https://img.shields.io/github/actions/workflow/status/micdah/yt-dl/build.yml?branch=master&label=build" alt="Build status"></a>
  <a href="https://github.com/micdah/yt-dl/tags"><img src="https://img.shields.io/github/v/tag/micdah/yt-dl?sort=semver&label=release" alt="Latest release"></a>
  <a href="https://github.com/micdah/yt-dl/pkgs/container/yt-dl"><img src="https://img.shields.io/badge/image-ghcr.io%2Fmicdah%2Fyt--dl-1971c2" alt="Container image: ghcr.io/micdah/yt-dl"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0--or--later-8957e5" alt="License: AGPL-3.0-or-later"></a>
</p>

<p align="center">
  <b><a href="#why-yt-dl">Features</a> · <a href="#take-the-tour">Tour</a> · <a href="#get-started">Get started</a> · <a href="#configuration">Configuration</a> · <a href="#development">Development</a></b>
</p>

<picture>
  <source media="(prefers-color-scheme: dark) and (prefers-reduced-motion: reduce)" srcset="docs/screenshots/library-dark.jpg">
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/demo-dark.webp">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/screenshots/library.jpg">
  <img src="docs/screenshots/demo.webp" alt="yt-dl in action: a pasted link shows the video's title, folder and file name, the download runs with live progress, then the video appears in the Library and plays in the browser">
</picture>

## Why yt-dl

<table>
  <tr>
    <td width="33%" valign="top">
      <img src="docs/readme/icons/server.svg" width="32" height="32" alt=""><br>
      <b>Runs on your server</b><br>
      Close the tab, downloads keep going. Several run at once, and cancelling one also removes its temporary files.
    </td>
    <td width="33%" valign="top">
      <img src="docs/readme/icons/folder-playlist.svg" width="32" height="32" alt=""><br>
      <b>Playlists that keep up</b><br>
      Tick the videos you want and they land in a folder linked to the playlist. One click later fetches whatever was added since.
    </td>
    <td width="33%" valign="top">
      <img src="docs/readme/icons/copy-check.svg" width="32" height="32" alt=""><br>
      <b>Never twice</b><br>
      A video you already have is skipped, whatever its name or folder.
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <img src="docs/readme/icons/folder.svg" width="32" height="32" alt=""><br>
      <b>Tidy by default</b><br>
      <code>Uploader - Title [id].mp4</code>, filed in the uploader's or the playlist's folder. Change either before you start.
    </td>
    <td width="33%" valign="top">
      <img src="docs/readme/icons/layout-grid.svg" width="32" height="32" alt=""><br>
      <b>A gallery of your folder</b><br>
      Thumbnails, search, sorting and playback, including videos that came from other apps.
    </td>
    <td width="33%" valign="top">
      <img src="docs/readme/icons/refresh.svg" width="32" height="32" alt=""><br>
      <b>Always current</b><br>
      yt-dlp updates itself on every start, and the UI offers a one-click update when a newer release is out.
    </td>
  </tr>
</table>

## Take the tour

### Paste a link, see what you get

The title, folder and file name are filled in before you start, ready to tweak. Downloads run on the server with live progress, several at a time.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/downloads-dark.png">
  <img src="docs/screenshots/downloads.png" alt="Downloads: a pasted link shows the video's title, a suggested folder and file name, above downloads in progress">
</picture>

### Whole playlists, your pick

Tick the videos you want. The ones you already have are greyed out and skipped, so filling in a series never leaves duplicates. The playlist goes into one folder, and any video can be renamed or sent to a folder of its own.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/playlist-dark.jpg">
  <img src="docs/screenshots/playlist.jpg" alt="Playlist: a pasted playlist lists its videos to pick from, with one being renamed and given its own folder, and those already downloaded or private greyed out">
</picture>

### Playlists that keep up

A playlist goes into a folder of its own, linked to the playlist. When new videos appear, open the folder and click **Check for new videos**: only the ones you don't have yet are downloaded, straight into that folder. The folder stays yours. Rename it, move videos in or out, or link any folder to a playlist later.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/linked-folder-dark.jpg">
  <img src="docs/screenshots/linked-folder.jpg" alt="Linked folder: a folder linked to a YouTube playlist, with its Check for new videos button and a notification that two new videos were queued">
</picture>

### Your folder as a gallery

Every video in the download folder shows up with a thumbnail, including ones that didn't come from the app. Browse by folder, search, sort, rename, move and delete files (several at once, or by dragging them onto a folder), and create, rename or delete folders, all from the browser.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/library-dark.jpg">
  <img src="docs/screenshots/library.jpg" alt="Library: a folder column beside a gallery of the download folder with thumbnails, durations, search and sorting">
</picture>

### Watch it right there

Play any file in the browser or save it to your device. Codec, resolution and file details are one click away.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/player-dark.jpg">
  <img src="docs/screenshots/player.jpg" alt="Player: a library video opened in the player, with its codec, resolution and file details expanded">
</picture>

## Get started

You need Docker on a `linux/amd64` host and a folder for your videos.

1. Save this as `compose.yaml`, with `/path/to/media` pointing at your folder:

   ```yaml
   services:
     yt-dl:
       image: ghcr.io/micdah/yt-dl:latest
       restart: unless-stopped
       ports:
         - "8080:8080"
       volumes:
         - /path/to/media:/downloads
         - yt-dl-config:/config

   volumes:
     yt-dl-config:
   ```

2. Run `docker compose up -d`.
3. Open `http://<server>:8080` (<http://localhost:8080> on the same machine) and paste a link.

New files belong to user and group `1000`. To change that, and for everything else you can set, see [Configuration](#configuration).

> [!WARNING]
> **LAN only.** There is no login. Don't expose it to the internet; put it behind a reverse proxy with authentication if you need remote access.

## Configuration

The full compose file, with the user and group that new files are written as:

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

| Path         | Contents                                                                                                                                                                                         |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/downloads` | Finished downloads and the library. Must be writable by `PUID:PGID`. Work in progress lives in `/downloads/.incomplete/` and is cleared on start.                                                |
| `/config`    | Database, thumbnail cache, server log (`logs/`), the working yt-dlp binary (`bin/yt-dlp`) and its cache. Owned by `PUID:PGID` (the container fixes ownership on start). Keep it on a local disk. |

### Environment

| Variable         | Default | Meaning                                                                                          |
| ---------------- | ------- | ------------------------------------------------------------------------------------------------ |
| `PUID`, `PGID`   | `1000`  | User and group the app runs as, and so the owner of new files.                                   |
| `UMASK`          | `002`   | Permission mask for new files. Has no effect on CIFS/SMB mounts, where the mount options decide. |
| `PORT`           | `8080`  | HTTP port inside the container.                                                                  |
| `MAX_CONCURRENT` | `3`     | Downloads running at once; more wait in a queue.                                                 |

### Logs

The server logs to `/config/logs/` (the newest five files of 5 MB) and to the container's output (`docker logs`). The list icon in the app's header opens the log beside the page, filtered by level, with each entry's details. Debug entries are only written in development.

### Cookies

To download age-restricted or members-only videos, put a Netscape-format `cookies.txt` in `/config`.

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
npm run openapi     # regenerate docs/design/openapi.json after an API change

# Real server in a container (reloads on source changes) + UI with hot reload.
# .dev/ holds its downloads and config; create it first so it is owned by you.
mkdir -p .dev/downloads .dev/config
PUID=$(id -u) PGID=$(id -g) docker compose -f compose.dev.yaml up --build   # /api on :8080
npm run dev                                                                  # UI on :5173
```

`test/smoke/smoke.sh` builds the image and downloads a short public video in a throwaway container, to check the whole chain against the real YouTube. `--skip-download` stops after checking that the server starts and serves relative asset URLs.

Pull requests run `npm run check`, `npm test` and the smoke script, and render the screenshots and demo, linked from the `screenshots` job's summary; see [ADR 0013](docs/adr/0013-ci-and-releases.md).

### Screenshots

The screenshots and the animated demo (`demo.webp`) above are generated from the UI running against the mock API, on a fixed clock, so they come out the same on every run. Each is rendered in the light and dark colour schemes (`*-dark.*`), and the README shows the one matching the reader's theme. The mock's thumbnails come from [picsum.photos](https://picsum.photos), so this needs network access. Regenerate them whenever a change alters what they show, and commit the new images with that change:

```sh
npx playwright install chromium   # once; or set CHROMIUM_PATH to an installed Chromium
npm run screenshots               # writes the images and demo to docs/screenshots/
```

## License

Copyright (C) 2026 Michael Dahl

This program is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. See [`LICENSE`](LICENSE).

If you run a modified version as a network service, the AGPL requires you to offer its source to its users. The **Source code** link in the app's header does that, as long as `repository.url` in `package.json` points at your version.

### Third-party software

The container image bundles [yt-dlp](https://github.com/yt-dlp/yt-dlp) (Unlicense) and Alpine Linux packages, including [FFmpeg](https://ffmpeg.org) (GPL). Their sources are available from those projects.

The icons in the README's logo and feature grid are from [Tabler Icons](https://tabler.io/icons) (MIT, Copyright (c) 2020-2026 Paweł Kuna).

### Responsible use

This tool downloads whatever a link points to. Only download content you have the right to, and respect the terms of the sites you download from.

## Documentation

- [`docs/adr/`](docs/adr/): architecture decision records, the source of truth for how and why things work.
- [`docs/design/openapi.json`](docs/design/openapi.json): the HTTP API as an OpenAPI document, also served at `/api/openapi.json` with Swagger UI at `/api/docs`; [`docs/design/api.md`](docs/design/api.md) covers its conventions.
- [`docs/design/README.md`](docs/design/README.md): UI design decisions.
- [`docs/research/`](docs/research/): yt-dlp and file-share findings behind the decisions.
