#!/bin/bash
# End-to-end check: builds the image, downloads a short public video through the API in a
# throwaway container, and verifies it lands in the library. Needs Docker and internet access.
# It also converts a generated video, so ffmpeg's real command runs without a download (ADR 0017).
# --skip-download stops after the server checks and the conversion; CI runs it that way as a blocking step (ADR 0012).
set -euo pipefail

readonly IMAGE="yt-dl:smoke"
readonly CONTAINER="yt-dl-smoke"
readonly PORT="18080"
readonly VIDEO_URL="https://www.youtube.com/watch?v=jNQXAC9IVRw"
readonly UNPLAYABLE_NAME="Smoke - Conversion [smoke-convert].mp4"
readonly API="http://localhost:${PORT}/api"
DOWNLOADS_DIR=""
SKIP_DOWNLOAD=false

# Reads the optional --skip-download flag; anything else is a usage error.
parse_args() {
  for arg in "$@"; do
    case "$arg" in
      --skip-download)
        SKIP_DOWNLOAD=true
        ;;
      *)
        echo "usage: $0 [--skip-download]" >&2
        exit 2
        ;;
    esac
  done
}

# Removes the container, its volumes and the downloaded files, whatever happened.
cleanup() {
  if docker container inspect "$CONTAINER" >/dev/null 2>&1; then
    docker rm --force --volumes "$CONTAINER" >/dev/null
  fi
  if [[ -n "$DOWNLOADS_DIR" ]]; then
    rm -rf "$DOWNLOADS_DIR"
  fi
}

# Polls until the server answers, so the test doesn't race container start-up.
wait_for_server() {
  for _ in $(seq 1 30); do
    if curl \
      --silent \
      --fail \
      "${API}/jobs" >/dev/null; then
      return 0
    fi
    sleep 1
  done
  echo "smoke: server did not start" >&2
  docker logs "$CONTAINER" >&2
  exit 1
}

# The UI must only use relative URLs, or it breaks behind a reverse-proxy path prefix (ADR 0004).
require_relative_asset_urls() {
  local page
  page="$(curl --silent "http://localhost:${PORT}/")"
  if [[ "$page" == *'="/'* ]]; then
    echo "smoke: index.html references an absolute path" >&2
    exit 1
  fi
}

# Without PUID/PGID, the app must run as the owner of /downloads (ADR 0004); /config shows who.
require_detected_identity() {
  local expected
  local actual
  expected="$(id -u):$(id -g)"
  actual="$(docker exec "$CONTAINER" stat -c '%u:%g' /config/logs)"
  if [[ "$actual" != "$expected" ]]; then
    echo "smoke: app runs as $actual, expected the owner of /downloads ($expected)" >&2
    exit 1
  fi
}

# With nothing mounted, /downloads is root's, and the entrypoint must refuse rather than run as root.
require_root_folder_refused() {
  local output
  # The timeout turns a regression that starts the server into a failure instead of a hang.
  if output="$(timeout 60 docker run --rm "$IMAGE" 2>&1)"; then
    echo "smoke: started without a /downloads mount, expected a refusal" >&2
    exit 1
  fi
  if [[ "$output" != *"belongs to root"* ]]; then
    echo "smoke: unexpected refusal: $output" >&2
    exit 1
  fi
}

# Runs the image's ffmpeg in the downloads folder, as its owner.
run_ffmpeg() {
  docker run \
    --rm \
    --user "$(id -u):$(id -g)" \
    --volume "${DOWNLOADS_DIR}:/downloads" \
    --workdir /downloads \
    --entrypoint ffmpeg \
    "$IMAGE" \
    -nostdin -v error "$@"
}

# Lists the generated video's cover flags, before the server has it.
describe_cover_flags() {
  docker run \
    --rm \
    --volume "${DOWNLOADS_DIR}:/downloads:ro" \
    --entrypoint ffprobe \
    "$IMAGE" \
    -v error \
    -show_entries stream_disposition=attached_pic,timed_thumbnails \
    -of default=noprint_wrappers=1 \
    "/downloads/${UNPLAYABLE_NAME}"
}

# Points the chapter reference at track 0, as in some downloads. ffmpeg then takes the cover for a
# chapter thumbnail and flags it as one.
drop_chapter_track_reference() {
  local video_file="$1"
  LC_ALL=C sed --in-place 's/chap\x00\x00\x00./chap\x00\x00\x00\x00/g' "$video_file"
  if [[ "$(describe_cover_flags)" != *"timed_thumbnails=1"* ]]; then
    echo "smoke: the generated cover isn't flagged as a chapter thumbnail" >&2
    exit 1
  fi
}

# Makes a short VP9 video too large for Apple TV, laid out like a real download: a source link, a
# chapter, a cover and subtitles.
create_unplayable_video() {
  local tags_file="${DOWNLOADS_DIR}/smoke-tags.txt"
  local cover_file="${DOWNLOADS_DIR}/smoke-cover.jpg"
  local subtitles_file="${DOWNLOADS_DIR}/smoke-subtitles.srt"
  printf '%s\n' \
    ';FFMETADATA1' \
    'comment=https://www.youtube.com/watch?v=smoke-convert' \
    '[CHAPTER]' \
    'TIMEBASE=1/1000' \
    'START=0' \
    'END=2000' \
    'title=Only chapter' \
    >"$tags_file"
  printf '%s\n' '1' '00:00:00,000 --> 00:00:01,000' 'Hello' >"$subtitles_file"
  run_ffmpeg \
    -f lavfi -i testsrc2=size=320x180 \
    -frames:v 1 \
    smoke-cover.jpg
  run_ffmpeg \
    -f lavfi -i testsrc2=size=2560x1440:rate=25:duration=2 \
    -f lavfi -i sine=duration=2 \
    -i smoke-cover.jpg \
    -i smoke-tags.txt \
    -i smoke-subtitles.srt \
    -map 0:v -map 1:a -map 2:v -map 4:s -map_metadata 3 -map_chapters 3 \
    -c:v:0 libvpx-vp9 -deadline realtime -cpu-used 8 \
    -c:a libopus -c:s mov_text -metadata:s:s:0 language=dan \
    -c:v:1 copy -disposition:v:1 attached_pic \
    "$UNPLAYABLE_NAME"
  rm "$tags_file" "$cover_file" "$subtitles_file"
  drop_chapter_track_reference "${DOWNLOADS_DIR}/${UNPLAYABLE_NAME}"
}

# Lists what matters about the generated video, one fact per line.
describe_video() {
  docker exec "$CONTAINER" ffprobe \
    -v error \
    -show_entries stream=codec_name,codec_tag_string,width:stream_disposition=attached_pic:stream_tags=language:format_tags=comment:chapter_tags=title \
    -of default=noprint_wrappers=1 \
    "/downloads/${UNPLAYABLE_NAME}"
}

# The server must replace the generated video with an HEVC one that kept everything else.
check_conversion() {
  local description=""
  for _ in $(seq 1 60); do
    description="$(describe_video)"
    if [[ "$description" == *"codec_name=hevc"* ]]; then
      break
    fi
    sleep 1
  done
  local expected
  for expected in \
    "codec_name=hevc" \
    "codec_tag_string=hvc1" \
    "width=2560" \
    "codec_name=opus" \
    "language=dan" \
    "attached_pic=1" \
    "comment=https://www.youtube.com/watch?v=smoke-convert" \
    "title=Only chapter"; do
    if [[ "$description" != *"$expected"* ]]; then
      echo "smoke: converted video lacks $expected:" >&2
      echo "$description" >&2
      docker logs "$CONTAINER" >&2
      exit 1
    fi
  done
}

# Polls the job list until the download is done, failing on error or timeout.
wait_for_download() {
  for _ in $(seq 1 120); do
    local jobs
    jobs="$(curl --silent "${API}/jobs")"
    if [[ "$jobs" == *'"state":"done"'* ]]; then
      return 0
    fi
    if [[ "$jobs" == *'"state":"failed"'* ]]; then
      echo "smoke: download failed: $jobs" >&2
      exit 1
    fi
    sleep 1
  done
  echo "smoke: download timed out" >&2
  exit 1
}

# Downloads the video through the API and checks it shows up in the library.
check_download() {
  curl \
    --silent \
    --fail \
    --header 'content-type: application/json' \
    --data "{\"url\":\"${VIDEO_URL}\"}" \
    "${API}/jobs" >/dev/null
  wait_for_download

  local library
  library="$(curl --silent "${API}/library")"
  if [[ "$library" != *'[jNQXAC9IVRw].mp4'* ]]; then
    echo "smoke: file missing from library: $library" >&2
    exit 1
  fi
}

# Runs the whole check; cleanup runs on any exit, so no container or files are left behind.
main() {
  parse_args "$@"
  trap cleanup EXIT
  cd "$(dirname "$0")/../.."

  docker build --quiet --tag "$IMAGE" . >/dev/null
  require_root_folder_refused
  # Like a real deployment, /downloads is a folder of the current user's; PUID/PGID are left
  # for the entrypoint to detect from it.
  DOWNLOADS_DIR="$(mktemp -d)"
  create_unplayable_video
  docker run \
    --detach \
    --name "$CONTAINER" \
    --publish "${PORT}:8080" \
    --volume "${DOWNLOADS_DIR}:/downloads" \
    --env CONVERT_TO_HEVC=true \
    "$IMAGE" >/dev/null
  wait_for_server
  require_detected_identity
  require_relative_asset_urls
  check_conversion

  if [[ "$SKIP_DOWNLOAD" == true ]]; then
    echo "smoke: ok (download skipped)"
    return 0
  fi
  check_download
  echo "smoke: ok"
}

main "$@"
