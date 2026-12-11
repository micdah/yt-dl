#!/bin/bash
# Starts the app as PUID:PGID (ADR 0004). Arguments, if given, replace the default command
# (compose.dev.yaml uses that to run with --watch).
set -euo pipefail

readonly DEFAULT_COMMAND=(node src/server/main.ts)

# Fails with a clear message unless the named variable holds a plain non-negative integer.
require_number() {
  local name="$1"
  local value="$2"
  if [[ ! "$value" =~ ^[0-9]+$ ]]; then
    echo "entrypoint: $name must be a number, got '$value'" >&2
    exit 1
  fi
}

# Fails unless the umask is an octal mode such as 002 or 0022.
require_umask() {
  local value="$1"
  if [[ ! "$value" =~ ^[0-7]{3,4}$ ]]; then
    echo "entrypoint: UMASK must be octal, like 002, got '$value'" >&2
    exit 1
  fi
}

# Fills an unset PUID or PGID from the owner of /downloads, so the app writes as whoever owns
# the mounted folder. A root-owned folder is refused: Docker creates a missing bind-mount source
# as root, and the image's own unmounted /downloads is root's too.
detect_identity() {
  if [[ -n "$PUID" ]]; then
    require_number PUID "$PUID"
    IDENTITY_SOURCE="user: PUID"
  else
    PUID="$(stat -c %u /downloads)"
    IDENTITY_SOURCE="user: owner of /downloads"
    require_not_root "owner" "$PUID"
  fi
  if [[ -n "$PGID" ]]; then
    require_number PGID "$PGID"
    IDENTITY_SOURCE="$IDENTITY_SOURCE, group: PGID"
  else
    PGID="$(stat -c %g /downloads)"
    IDENTITY_SOURCE="$IDENTITY_SOURCE, group: group of /downloads"
    require_not_root "group" "$PGID"
  fi
}

# Stops with a fix-it message when a detected id is root's. Explicit PUID/PGID=0 never get here.
# Rootless Docker/Podman and Docker Desktop show the host user's folder as root's, hence the hint.
require_not_root() {
  local which="$1"
  local detected="$2"
  if [[ "$detected" == "0" ]]; then
    echo "entrypoint: /downloads belongs to root (its $which is 0). Mount your video folder at /downloads and make it owned by your user (chown), or set PUID and PGID. With rootless Docker, Podman or Docker Desktop, where root in the container is your own user, set PUID=0 and PGID=0." >&2
    exit 1
  fi
}

# The runtime user owns /config. Only entries with the wrong owner are changed, so a large
# thumbnail cache doesn't slow every start. /downloads is user data and is never chowned.
prepare_config_dir() {
  find /config \
    \( ! -user "$PUID" -o ! -group "$PGID" \) \
    -exec chown -h "$PUID:$PGID" {} +
}

# Drops root and replaces this shell with the app, so signals from tini reach node directly.
start_as_runtime_user() {
  exec setpriv \
    --reuid="$PUID" \
    --regid="$PGID" \
    --clear-groups \
    --inh-caps=-all \
    "$@"
}

# Validates settings, then starts the given command (or the default) with the right identity.
main() {
  local command=("$@")
  if [[ ${#command[@]} -eq 0 ]]; then
    command=("${DEFAULT_COMMAND[@]}")
  fi

  require_umask "$UMASK"
  umask "$UMASK"

  # Started with compose `user:` (or similar): no privileges to change, so run as-is.
  if [[ "$(id -u)" != "0" ]]; then
    exec "${command[@]}"
  fi

  PUID="${PUID:-}"
  PGID="${PGID:-}"
  detect_identity
  # Shows in docker logs, so a wrong owner is easy to spot.
  echo "entrypoint: running as $PUID:$PGID ($IDENTITY_SOURCE)" >&2
  prepare_config_dir
  start_as_runtime_user "${command[@]}"
}

main "$@"
