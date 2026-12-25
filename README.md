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
  <b><a href="#why-yt-dl">Features</a> · <a href="#take-the-tour">Tour</a> · <a href="#get-started">Get started</a> · <a href="#configuration">Configuration</a> · <a href="#troubleshooting">Troubleshooting</a> · <a href="#development">Development</a></b>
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
      Tick the videos you want and they land in a folder linked to the playlist. One click later lists whatever was added since, ready to download.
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
  <img src="docs/screenshots/playlist.jpg" alt="Playlist: a pasted playlist lists its videos to pick from, with one being renamed and given its own folder, and those already downloaded or members-only greyed out">
</picture>

### Playlists that keep up

A playlist goes into a folder of its own, linked to the playlist. When new videos appear, open the folder and click **Check for new videos**: the ones you don't have yet are listed, ready to download into that folder, and you can untick or rename any first. **Check all playlists** does every linked folder at once. The folder stays yours. Rename it, move videos in or out, or link any folder to a playlist later.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/linked-folder-dark.jpg">
  <img src="docs/screenshots/linked-folder.jpg" alt="Linked folder: a folder linked to a YouTube playlist, with the dialog listing its two new videos, ticked and ready to download">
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

You need Docker on a `linux/amd64` host.

1. Create a folder for your videos as your own user, not with `sudo`. The app runs as the folder's owner, and a folder that Docker has to create for you belongs to root:

   ```sh
   mkdir -p ~/videos
   ```

2. Save this as `compose.yaml`, with `/path/to/videos` replaced by your folder's full path (`echo ~/videos` prints it):

   ```yaml
   services:
     yt-dl:
       image: ghcr.io/micdah/yt-dl:latest
       restart: unless-stopped
       ports:
         - "8080:8080"
       volumes:
         - /path/to/videos:/downloads
         - yt-dl-config:/config

   volumes:
     yt-dl-config:
   ```

3. Run `docker compose up -d`.
4. Run `docker compose logs yt-dl` to check it started. Near the top it names the user it runs as, with your own ids:

   ```text
   entrypoint: running as 1000:1000 (user: owner of /downloads, group: group of /downloads)
   ```

   If it shows an error instead, see [Troubleshooting](#troubleshooting).

5. Open `http://<server>:8080` (<http://localhost:8080> on the same machine) and paste a link.

New files belong to the folder's owner and group. To choose another user, and for everything else you can set, see [Configuration](#configuration).

> [!WARNING]
> **LAN only.** There is no login. Don't expose it to the internet; put it behind a reverse proxy with authentication if you need remote access.

### Updating

In the folder with `compose.yaml`:

```sh
docker compose pull
docker compose up -d
```

yt-dlp also updates itself every time the container starts, so `docker compose restart` is enough to pick up a new yt-dlp release.

## Configuration

The full compose file:

```yaml
services:
  yt-dl:
    image: ghcr.io/micdah/yt-dl:latest # or build: . for a local build
    restart: unless-stopped
    ports:
      - "8080:8080"
    environment:
      # Optional: who new files belong to. Empty means the owner of /downloads; see User and group.
      PUID: ${PUID:-}
      PGID: ${PGID:-}
      # Optional: convert videos that Plex on Apple TV can't play; see Plex on Apple TV.
      # CONVERT_TO_HEVC: "true"
    volumes:
      - /path/to/videos:/downloads
      - yt-dl-config:/config

volumes:
  yt-dl-config:
```

Or with plain Docker:

```sh
docker run -d -p 8080:8080 \
  -v /path/to/videos:/downloads -v yt-dl-config:/config ghcr.io/micdah/yt-dl:latest
```

Images are `linux/amd64`, published by builds of `master`, and tagged `latest` and `<version>` (e.g. `0.1.42`). To build your own, run `docker build -t yt-dl .` in a checkout.

### User and group

The app runs as the owner and group of the folder mounted at `/downloads`, so new videos belong to the same user as the folder. `/config` needs nothing from you: the container gives it to that user on every start.

Set `PUID` and `PGID` when new files should belong to someone else, such as a `media` group that your media server reads from, or when the folder belongs to root and should stay that way. Either can be set alone; the other still comes from the folder. To look up the numbers:

```sh
id -u alice                  # a user's id
getent group media           # a group's id, the third field
stat -c '%u %g' /srv/media   # the owner and group of another folder
```

Both ways below need the `environment:` lines from the full compose file above in your `compose.yaml`; without them, Compose ignores the values. Then put them in a `.env` file next to `compose.yaml`. Compose reads it on every `up`, so the choice also survives updates:

```sh
PUID=1000
PGID=1000
```

Or pass them for a single start, for example to match another folder:

```sh
PUID=$(stat -c %u /srv/media) PGID=$(stat -c %g /srv/media) docker compose up -d
```

A later `docker compose up -d` without them goes back to the folder's owner, so use `.env` for a lasting choice. With plain Docker, add `-e PUID=… -e PGID=…`. `PUID=0` and `PGID=0` run the app as root, and new files then belong to root.

### Volumes

| Path         | Contents                                                                                                                                                                                                                               |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/downloads` | Finished downloads and the library. Its owner is the user the app runs as, unless `PUID`/`PGID` say otherwise, and that user must be able to write to it. Work in progress lives in `/downloads/.incomplete/` and is cleared on start. |
| `/config`    | Database, thumbnail cache, server log (`logs/`), the working yt-dlp binary (`bin/yt-dlp`) and its cache. Owned by the user the app runs as (the container fixes ownership on start). Keep it on a local disk.                          |

### Environment

| Variable          | Default                         | Meaning                                                                                                                |
| ----------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `PUID`, `PGID`    | owner and group of `/downloads` | User and group the app runs as, and so the owner of new files. See [User and group](#user-and-group).                  |
| `UMASK`           | `002`                           | Permission mask for new files. Has no effect on CIFS/SMB mounts, where the mount options decide.                       |
| `PORT`            | `8080`                          | HTTP port inside the container.                                                                                        |
| `MAX_CONCURRENT`  | `3`                             | Downloads running at once; more wait in a queue.                                                                       |
| `CONVERT_TO_HEVC` | `false`                         | `true` converts videos that Plex on Apple TV can't play. It replaces files; see [Plex on Apple TV](#plex-on-apple-tv). |

### Plex on Apple TV

Plex on Apple TV plays AV1 and VP9 only up to 1080p, and AV1 only up to 30 fps. YouTube has nothing else above 1080p, so 4K videos need Plex to transcode them, or fail with "Playback Error".

Up to 1080p there is nothing to set up: the app downloads a version that plays whenever there is one as good. For 4K, set `CONVERT_TO_HEVC` to `true`, and the app converts the videos Apple TV can't play to HEVC, which it plays up to 4K. Before you turn it on:

- **It covers your whole library,** not just new downloads: every MP4 with a video id in its name and a source link. Other files are left alone.
- **Originals are replaced, not kept.** The file keeps its name, folder, audio, subtitles, cover and chapters. Quality drops slightly, the file usually grows, and a video that is wider than 3840 or taller than 2160 pixels, such as a large portrait one, is scaled down to fit. To get an original back, turn conversion off, delete the file and download it again.
- **Your browser may not play HEVC.** Apple devices do. Firefox and Chrome depend on the computer's hardware, so a converted video may no longer play in the app there.
- **It is slow.** One 4K video can take twice its length or more, using every core at the lowest priority. Videos are converted one at a time, newest first, and stay watchable elsewhere until then. If you are watching one in the app when it is replaced, reload the page.

The [log](#logs) shows each conversion as it starts, finishes or fails. A failed one leaves the original in place and is tried again after a restart. To stop converting, remove the variable and run `docker compose up -d`.

### Logs

The server logs to `/config/logs/` (at most the newest five files of 5 MB) and to the container's output (`docker logs`). The list icon in the app's header opens the log beside the page, filtered by level, with each entry's details. Debug entries are only written in development.

### Cookies

To download age-restricted or members-only videos, put a Netscape-format `cookies.txt` in `/config`.

A video whose download fails because it needs sign-in is then marked unavailable in playlist previews and left out of playlist checks, so it isn't offered again. Adding, replacing or removing `cookies.txt` offers these videos again.

### Behind a reverse proxy

The app works under a path prefix. The proxy must strip the prefix, and the page needs its trailing slash, because all URLs are relative to it. For nginx:

```nginx
location = /yt-dl { return 301 /yt-dl/; }
location /yt-dl/ {
  proxy_pass http://yt-dl:8080/;   # the trailing slash strips /yt-dl/
}
```

### Network shares

`/downloads` may be an SMB/CIFS mount. Ownership and modes are then set by the mount options (`uid`, `gid`, `file_mode`), and the app runs as the mount's `uid` and `gid`, so it can write without further setup. A mount without `uid`/`gid` options shows as root's, and the container refuses to start until you add them or set `PUID`/`PGID` to ids the mount lets write. Changes made by other machines on the share show up the next time the Library is opened or refreshed.

## Troubleshooting

Start with `docker compose logs yt-dl`: when the container stops, it says why there.

**`/downloads belongs to root`.** The folder mounted at `/downloads` is owned by root. Usually it didn't exist and Docker created it, or the path in `compose.yaml`'s `volumes:` is wrong or missing. Check the path, then give the folder to your user and start again:

```sh
sudo chown "$(id -u):$(id -g)" /path/to/videos
docker compose up -d
```

To keep the folder root's, set `PUID`/`PGID` to a user who can write to it instead (see [User and group](#user-and-group)).

If the folder already belongs to you and you use rootless Docker, Podman or Docker Desktop, root inside the container is your own user, so your folder shows up there as root's. Set `PUID=0` and `PGID=0`: the app then writes as your user on the host.

**`cannot write to … make it writable by 1000:1000 (PUID:PGID)`.** The user the app runs as can't write to that folder, usually because `PUID`/`PGID` name someone other than its owner. Remove them to run as the owner, change the folder's owner or permissions, or on an SMB share, fix the mount's `uid`/`gid`.

**`port is already allocated` or `address already in use`.** Something else on the host uses port 8080. Change the left side of the port mapping, for example `"8081:8080"`, and open port 8081 instead.

**`no matching manifest` or `exec format error`.** The image is built for `linux/amd64` only, so it doesn't run on ARM hosts such as a Raspberry Pi.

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
# .dev/ holds its downloads and config; create it first, as the server runs as its owner.
mkdir -p .dev/downloads .dev/config
docker compose -f compose.dev.yaml up --build   # /api on :8080
npm run dev                                     # UI on :5173
```

`test/smoke/smoke.sh` builds the image and downloads a short public video in a throwaway container, to check the whole chain against the real YouTube. `--skip-download` stops after checking that the server starts as the owner of `/downloads` (and refuses a root-owned one), serves relative asset URLs and converts a generated video to HEVC.

Pull requests run `npm run check`, `npm test` and the smoke script, and render the screenshots and demo, linked from the `screenshots` job's summary; see [ADR 0012](docs/adr/0012-ci-releases-and-dependencies.md).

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

- [`docs/adr/`](docs/adr/): architecture decision records: what was decided and why, and the rules changes must follow.
- [`docs/design/openapi.json`](docs/design/openapi.json): the HTTP API as an OpenAPI document, also served at `/api/openapi.json` with Swagger UI at `/api/docs`; [`docs/design/api.md`](docs/design/api.md) covers its conventions.
- [`docs/design/README.md`](docs/design/README.md): UI design decisions.
- [`CONTRIBUTING.md`](CONTRIBUTING.md): how to handle dependency update PRs.
