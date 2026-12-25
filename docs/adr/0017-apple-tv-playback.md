# 0017 — Playback on Apple TV

## Context

Plex on Apple TV is the main playback target (ADR 0001). The Plex app tells the server which video it can play, per codec, and the server has to transcode the rest. Transcoding 4K while someone watches is more than a small server can do, and Plex may be set up not to transcode at all, so such a file fails to play.

The app accepts AV1 and VP9 only up to 1920x1080, and AV1 only up to 30 fps. It accepts H.264 and HEVC up to 3840x2160, and Opus audio with any of them. YouTube offers nothing but AV1 and VP9 above 1080p, so no choice of format gives a 4K file that plays. The limits were read from the Plex server's log for one Apple TV. Other models and app versions may differ.

## Decision

- **One rule says what direct plays.** The format choice and the conversion both use it. Width and height are limited separately, so cropped widescreen and portrait videos count as too large even when their pixel count is small. A codec without known limits is left alone.
- **The format choice never trades resolution, frame rate or HDR for playability.** When the best format doesn't direct play, a job takes the best one that does among those with the same frame size and dynamic range and at least the same frame rate. When there is none, it downloads the best format anyway.
- **The probe picks the format, yt-dlp has the last word.** The choice comes from the job's own probe (ADR 0007) and is passed as a format id. If that format is gone by the time of the download, yt-dlp's own choice applies.
- **Conversion to HEVC is opt-in,** because it takes hours of processor time on a large library and replaces files. When it is on, it covers the whole library, new downloads and older files alike.
- **Only files that can be downloaded again are converted:** mp4 files with a video id in the name (ADR 0006) and a source link. Conversion loses some quality and the original isn't kept, so nothing that might be the only copy is touched.
- **Conversion is work on the library, not a job.** It takes no download slot, and a new video is in the library before it is converted. Files are converted one at a time, newest first, at the lowest processor priority. What is left to do is read from the library index (ADR 0009), so nothing about it is stored.
- **Only the video is re-encoded.** Audio, subtitles, cover, tags and chapters are copied. A frame larger than the limits of HEVC is scaled down to fit, which for a tall portrait video means less resolution.
- **An original is replaced only by a checked file:** one made without decoding errors that direct plays, lasts as long, its video included, and still has the audio and cover. The replacement keeps the file's name, folder, source link and added date, and follows a file that was renamed or moved meanwhile. A file changed or deleted meanwhile is left as it is.
- **The original stays on the share until its replacement is in place.** It steps aside into a hidden directory that, unlike work in progress, is never cleared, and is deleted last. A replacement cut short by a crash or a failing share is settled by the next scan or change of the library: unless the complete new file is in its place, the original goes back.
- **A failed conversion leaves the original** and is tried again only after a restart or when the file changes. Stopping the server drops the running conversion, which then starts over.
- Progress and failures are reported in the log only (ADR 0016).

## Consequences

- Without conversion, videos above 1080p don't play on Apple TV.
- With it, a new 4K video plays there only once it is converted, which can take longer than the video lasts. It plays elsewhere meanwhile.
- In the app's own player, a converted file needs a browser and device that decode HEVC. Apple devices do; some others play only the original.
- Replacing a file breaks off playback of it in the app, because the player reads the file in parts. Reloading plays the new file.
- Converted files are often larger than the originals, and slightly worse.
- Turning conversion off doesn't bring originals back. They have to be deleted and downloaded again.
- At 50 or 60 fps and in portrait, VP9 or H.264 replaces AV1, so those files are larger.
- When Apple TV or Plex accepts more, only the limits change. Files already converted stay as they are.
