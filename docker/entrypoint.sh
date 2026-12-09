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

  require_number PUID "$PUID"
  require_number PGID "$PGID"
  prepare_config_dir
  start_as_runtime_user "${command[@]}"
}

main "$@"
