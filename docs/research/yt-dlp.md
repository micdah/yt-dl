# Research: yt-dlp capabilities

Date: 2026-12-09. yt-dlp `2026.12.06` (`yt-dlp_linux`), ffmpeg 7.1.6 (Debian trixie), Node 26.14 (`node:26-slim`).
All experiments ran in the scratch image (`scratch/Dockerfile`), never on the host. Reproduce with:

```sh
docker build -t yt-dl-scratch docs/research/scratch
```

**Verdict: yt-dlp fits every goal.** No alternative tool needed.

## Results

| Goal                             | Result       | Notes for implementation                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Infer file name                  | ✅           | `--print filename -o '%(title)s [%(id)s].%(ext)s'` (with `--simulate`) gives the final name, e.g. `Me at the zoo [jNQXAC9IVRw].webm`. Field values are sanitised (`/` → `⧸`). The extension depends on the chosen format/merge container. _ADR 0006: the app builds `"Uploader - Title [id]"` from probe JSON instead._                                                                                                                     |
| `%` in `-o`                      | ⚠️           | Literal `%` in `-o` is interpreted: `100%%` → `100%`, `%(title)s` is expanded, and an unterminated `%(` makes yt-dlp exit 2. Names must be escaped (`%` → `%%`). _Not needed: yt-dlp never sees a name (ADR 0001, 0006)._                                                                                                                                                                                                                   |
| Overwrite mid-download           | ⚠️           | If the target appears **after** the download started, `MoveFiles` replaces it (`WARNING: Replacing existing file`) and exits 0. With `-w` the file stays in temp, yet `FINAL` still prints the target path and the exit code is 0. _ADR 0001: yt-dlp's home is the job dir and the app does the final move itself._                                                                                                                         |
| Cookies                          | ⚠️           | `--cookies FILE` both reads **and writes back** the jar on exit, so concurrent processes would rewrite a shared file. Use a per-job copy.                                                                                                                                                                                                                                                                                                   |
| Custom name                      | ✅ with care | **yt-dlp does not sanitise literal text in `-o`**: `-o '../etc/My: name/x.%(ext)s'` printed `../etc/My: name/x.webm`. The app must sanitise the user's name itself (strip path separators, leading dots, control chars, limit length) and only append `.%(ext)s`.                                                                                                                                                                           |
| Progress                         | ✅           | `--newline --progress --progress-template 'download:<prefix>%(progress)j'` prints one JSON object per line on **stdout** (`status`, `downloaded_bytes`, `total_bytes`/`total_bytes_estimate`, `speed`, `eta`, `tmpfilename`). **`--print` implies `--quiet`**, so `--progress` is needed to keep progress output. Postprocessor events (`--progress-template 'postprocess:…'`) go to **stderr** (`Merger`, `MoveFiles`, `ExtractAudio`, …). |
| Overall progress for video+audio | ✅           | `bv*+ba` downloads two files one after the other, each with its own 0–100 %. `--print 'before_dl:%(requested_formats.:.{format_id,filesize,filesize_approx})j'` gives the parts and their sizes. Tag progress lines with `%(info.format_id)s` and sum the bytes for overall %. For single-format downloads (e.g. audio) the list is **empty** (`FORMATS []`), so fall back to the progress line's `total_bytes`/`total_bytes_estimate`.     |
| Cancel + cleanup                 | ✅           | Spawn with `detached: true` and kill the **process group** (`process.kill(-pid, 'SIGTERM')`). The PyInstaller binary forks a child process, so killing only the parent pid isn't enough. After exit, `.part` files remain in the per-job temp dir (`-P temp:<dir>`). `rm -rf <dir>` removes everything. yt-dlp also leaves the empty per-job temp dir behind after **successful** jobs, so the app removes it in both cases.                |
| PyInstaller temp                 | ⚠️           | The one-file binary unpacks to `/tmp/_MEI*` on every run (≈0.6 s start-up). SIGTERM cleans it up, **SIGKILL leaks it**. Use SIGTERM, and only escalate to SIGKILL after a timeout. The one-dir build (`yt-dlp_linux.zip`) avoids this (0.29 s start-up, no `/tmp` use) but is 95 MB vs 40 MB and **cannot self-update** (see "Staying current").                                                                                            |
| Parallel                         | ✅           | Three simultaneous processes with separate temp dirs finished fine with no conflicts. The shared cache dir (`$HOME/.cache/yt-dlp`) was not an issue.                                                                                                                                                                                                                                                                                        |
| Final placement                  | ✅           | With `-P home:/downloads -P temp:/downloads/.incomplete/<job>`, yt-dlp downloads and merges in the temp dir, then `MoveFiles` moves the result into `/downloads`. This was verified on the real SMB share. Keeping temp on the same volume makes it a rename. `--print 'after_move:%(filepath)s'` reports the final path. _Not used by the app: yt-dlp's home is the job dir and the app moves the file itself (ADR 0001)._                 |
| Name collision                   | ⚠️           | If the target already exists, yt-dlp **silently skips** the download, exits 0, and `after_move` prints the existing path. The app must check for an existing file before starting, or it reports a false "done".                                                                                                                                                                                                                            |
| Playlists                        | ⚠️           | `watch?v=X&list=Y` downloads the **whole playlist** by default. `--no-playlist` limits it to the video. A pure `playlist?list=Y` URL still expands even with `--no-playlist`. A probe step (`--flat-playlist -J`, checking `_type == "playlist"`) detects this, and also lists the playlist's videos (see "Playlist probe").                                                                                                                |
| Audio only                       | ✅           | `-x --audio-format m4a` works (ffmpeg `ExtractAudio`).                                                                                                                                                                                                                                                                                                                                                                                      |
| JS runtime                       | ✅           | Without one, YouTube extraction prints a deprecation warning and may miss formats. Only `deno` is enabled by default. `--js-runtimes node` uses the container's Node, so no extra runtime is needed. The official binary bundles the EJS solver scripts.                                                                                                                                                                                    |
| ffmpeg                           | ✅           | Required for merging and audio extraction. The Debian package works.                                                                                                                                                                                                                                                                                                                                                                        |
| Staying current                  | —            | Releases roughly every 2–4 weeks (2026.10.21, 10.26, 11.23, 12.06). `yt-dlp -U` works for the one-file binary (tested 2026.11.23 → 12.06) as long as its path is writable by the running user. The one-dir build refuses to update ("unpackaged executables"). → decision record.                                                                                                                                                           |

## Formats and playback (Plex / Apple TV)

- yt-dlp's default sort chose **AV1 3840x2160@60 + Opus** for Big Buck Bunny 4K60 (`aqz-KE-bpKQ`). A test with `-S res,ext:mp4:m4a` forced AAC audio for no benefit and was dropped.
- Verified on Apple TV + Plex (Dashboard: **Direct Play**):
  - AV1 4K60 + Opus in mp4, mkv and webm: all direct-play.
  - VP9 4K60 + Opus: direct-play.
  - VP9 1080p webm: direct-play.
- AV1 files are about half the size of VP9 at the same resolution and fps, with comparable quality.
- `--embed-metadata` writes `title`, `artist` (uploader), `date`, `description`/`synopsis` and **`comment` = source URL** into mp4 tags.
- `--embed-thumbnail` adds an attached-pic stream (PNG) to mp4 and m4a. `ffmpeg -i f -map 0:v -frames:v 1 cover.jpg` extracts it in about 0.07 s.
- In-browser AV1 playback needs decoder support (Chrome, Firefox, Edge; Safari only with AV1 hardware).

Decisions: ADR 0001 (format), ADR 0006 (naming), ADR 0007 (playlists), ADR 0005 (updates).

## Playlist probe

Measured with yt-dlp `2026.10.26` outside the scratch image, against public Blender playlists.

- `--flat-playlist -J` on `playlist?list=…` (84 videos) returned `_type: "playlist"` with `id`, `title`, `uploader`, `channel`, `webpage_url` and `playlist_count`, in about 1 s. The JSON was 116 KB.
- Each entry is `_type: "url"`, `ie_key: "Youtube"`, with `id`, `url` (`https://www.youtube.com/watch?v=<id>`), `title`, `duration`, `uploader`, `uploader_id`, `channel`, `channel_id`, `thumbnails` (two `i.ytimg.com` sizes, largest last), `view_count`, `live_status` and `availability`. `live_status` and `availability` were `null` for every public video.
- A channel tab (`@name/videos`) is also a `playlist`, but its entries have **no** `uploader` or `channel` (both `null`). The playlist-level `uploader`/`channel` name the channel.
- No private or deleted entries were observed: YouTube hides unavailable videos from playlists by default. The `[Private video]` / `[Deleted video]` titles and `availability` values that ADR 0007 checks for are best effort.

### Unavailable playlist entries

Date: 2026-12-14. Read from the yt-dlp `2026.10.26` source; not run against YouTube.

- yt-dlp does not leave unavailable videos hidden. For a playlist (a page with playlist metadata, not a channel tab), `YoutubeTabIE` calls `_reload_with_unavailable_videos` (`yt_dlp/extractor/youtube/_tab.py`), which fetches the playlist again with unavailable videos included ("Redownloading playlist API JSON with unavailable videos"). Private, deleted and region-blocked entries can therefore appear in `--flat-playlist` output.
- `--compat-options no-youtube-unavailable-videos` skips the re-fetch and keeps YouTube's default of hiding them. The app doesn't pass it.
- This corrects the earlier note above that YouTube hides such entries.
- Update 2026-12-15: the probe now passes the option (`src/server/ytdlp/client.ts`), so "The app doesn't pass it" above no longer applies.

## Scratch scripts

- `scratch/Dockerfile`: research image (Node 26 slim + ffmpeg + pinned yt-dlp, checksum verified).
- `scratch/cancel-test.mjs`: spawn, cancel after N s, list leftovers.
- `scratch/watch-test.mjs`: log `fs.watch` events and stat output (see `library.md`).
