#!/bin/bash
# End-to-end check: builds the image, downloads a short public video through the API in a
# throwaway container, and verifies it lands in the library. Needs Docker and internet access.
# --skip-download stops after the server checks; CI runs it that way as a blocking step (ADR 0013).
set -euo pipefail

readonly IMAGE="yt-dl:smoke"
readonly CONTAINER="yt-dl-smoke"
readonly PORT="18080"
readonly VIDEO_URL="https://www.youtube.com/watch?v=jNQXAC9IVRw"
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
  docker run \
    --detach \
    --name "$CONTAINER" \
    --publish "${PORT}:8080" \
    --volume "${DOWNLOADS_DIR}:/downloads" \
    "$IMAGE" >/dev/null
  wait_for_server
  require_detected_identity
  require_relative_asset_urls

  if [[ "$SKIP_DOWNLOAD" == true ]]; then
    echo "smoke: ok (download skipped)"
    return 0
  fi
  check_download
  echo "smoke: ok"
}

main "$@"
