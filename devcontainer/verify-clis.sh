#!/usr/bin/env sh
# Start every CLI named on the command line, and fail if any does not start or
# reports a version other than the one given.
# Each image runs this at build time for everything it claims to ship.
#
# Usage: daax-verify-clis <command>[=<version>]...
set -eu

# Generous, because CI builds linux/arm64 under emulation, where starting a
# Node CLI is slow. A broken CLI fails at once.
LIMIT=60

if [ "$#" -eq 0 ]; then
  echo "usage: daax-verify-clis <command>[=<version>]..." >&2
  exit 2
fi

# A throwaway home keeps first-run state out of the image.
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT

# Whether the output in $2 contains version $1, and not just as part of another.
reports() {
  escaped="$(printf '%s' "$1" | sed 's/[.]/\\./g')"
  printf '%s\n' "$2" | grep -Eq "(^|[^0-9.])$escaped(\$|[^0-9.-]|\\.(\$|[^0-9]))"
}

failed=""
for item in "$@"; do
  cli="${item%%=*}"
  want=""
  case "$item" in *=*) want="${item#*=}" ;; esac
  case "$cli" in
    go) flag=version ;;
    tmux) flag=-V ;;
    # Has no version flag: anything but --help starts its installer.
    get-shit-done-cc) flag=--help ;;
    # Older releases (2.5.0, for one) ignore --version and start a server, and the check
    # also has to work on an already published parent image.
    mcp-inspector) if [ -n "$want" ]; then flag=--version; else flag=--help; fi ;;
    *) flag=--version ;;
  esac
  if ! command -v "$cli" >/dev/null 2>&1; then
    echo "FAIL $cli: not found on PATH" >&2
    failed="$failed $cli"
  elif output="$(HOME="$scratch" TMPDIR="$scratch" timeout "$LIMIT" "$cli" "$flag" </dev/null 2>&1)"; then
    if [ -n "$want" ] && ! reports "$want" "$output"; then
      echo "FAIL $cli: expected version $want, got:" >&2
      printf '%s\n' "$output" | head -n 10 >&2
      failed="$failed $cli"
      continue
    fi
    echo "ok   $cli: $(printf '%s\n' "$output" | grep -m 1 '[^[:space:]]' || true)"
  else
    echo "FAIL $cli: '$cli $flag' failed or ran longer than ${LIMIT}s:" >&2
    printf '%s\n' "$output" | head -n 10 >&2
    failed="$failed $cli"
  fi
done

if [ -n "$failed" ]; then
  echo "CLIs that failed the check:$failed" >&2
  exit 1
fi
