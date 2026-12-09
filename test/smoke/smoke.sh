#!/bin/bash
# Manual end-to-end check: builds the image, downloads a short public video through the API in a
# throwaway container, and verifies it lands in the library. Needs Docker and internet access.
set -euo pipefail

readonly IMAGE="yt-dl:smoke"
readonly CONTAINER="yt-dl-smoke"
readonly PORT="18080"
readonly VIDEO_URL="https://www.youtube.com/watch?v=jNQXAC9IVRw"
readonly API="http://localhost:${PORT}/api"
DOWNLOADS_DIR=""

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

# Runs the whole check; cleanup runs on any exit, so no container or files are left behind.
main() {
  trap cleanup EXIT
  cd "$(dirname "$0")/../.."

  docker build --quiet --tag "$IMAGE" . >/dev/null
  # Like a real deployment, /downloads is a mount the runtime user can write to.
  DOWNLOADS_DIR="$(mktemp -d)"
  docker run \
    --detach \
    --name "$CONTAINER" \
    --publish "${PORT}:8080" \
    --env PUID="$(id -u)" \
    --env PGID="$(id -g)" \
    --volume "${DOWNLOADS_DIR}:/downloads" \
    "$IMAGE" >/dev/null
  wait_for_server
  require_relative_asset_urls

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
  echo "smoke: ok"
}

main "$@"
