#!/usr/bin/env sh
# Start every CLI named on the command line, and fail if any does not start.
# Each image runs this at build time for everything it claims to ship.
#
# Usage: daax-verify-clis <command>...
set -eu

# Generous, because CI builds linux/arm64 under emulation, where starting a
# Node CLI is slow. A broken CLI fails at once.
LIMIT=60

if [ "$#" -eq 0 ]; then
  echo "usage: daax-verify-clis <command>..." >&2
  exit 2
fi

# A throwaway home keeps first-run state out of the image.
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT

failed=""
for cli in "$@"; do
  case "$cli" in
    go) flag=version ;;
    tmux) flag=-V ;;
    # Has no version flag: anything but --help starts its installer.
    get-shit-done-cc) flag=--help ;;
    # Older releases (2.5.0, for one) ignore --version and start a server, and the check
    # also has to work on an already published parent image.
    mcp-inspector) flag=--help ;;
    *) flag=--version ;;
  esac
  if ! command -v "$cli" >/dev/null 2>&1; then
    echo "FAIL $cli: not found on PATH" >&2
    failed="$failed $cli"
  elif output="$(HOME="$scratch" TMPDIR="$scratch" timeout "$LIMIT" "$cli" "$flag" </dev/null 2>&1)"; then
    echo "ok   $cli: $(printf '%s\n' "$output" | grep -m 1 '[^[:space:]]' || true)"
  else
    echo "FAIL $cli: '$cli $flag' failed or ran longer than ${LIMIT}s:" >&2
    printf '%s\n' "$output" | head -n 10 >&2
    failed="$failed $cli"
  fi
done

if [ -n "$failed" ]; then
  echo "CLIs that do not start:$failed" >&2
  exit 1
fi
