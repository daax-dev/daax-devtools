#!/usr/bin/env bash
set -euo pipefail

MODE="${1:-build}"
EXPECTED_VERSION="${HERDR_EXPECTED_VERSION:-${HERDR_VERSION:-0.9.5}}"
EXPECTED_VERSION="${EXPECTED_VERSION#v}"

log() {
  printf '[herdr:%s] %s\n' "$MODE" "$*"
}

fail() {
  printf '[herdr:%s] ERROR: %s\n' "$MODE" "$*" >&2
  exit 1
}

VERIFY_TMP="$(mktemp -d "${TMPDIR:-/tmp}/herdr-verify.XXXXXX")" \
  || fail "could not create verification temp directory"

cleanup_verify_tmp() {
  local status=$?
  if [[ "${KEEP_HERDR_VERIFY_LOGS:-}" == "1" || "${KEEP_HERDR_SMOKE_LOGS:-}" == "1" ]]; then
    log "kept verification logs in $VERIFY_TMP"
  else
    rm -rf "$VERIFY_TMP"
  fi
  return "$status"
}

trap cleanup_verify_tmp EXIT

RUNTIME_SMOKE_TMP=""
RUNTIME_SMOKE_SERVER_PID=""
RUNTIME_SMOKE_CLEANED=0

cleanup_runtime_smoke() {
  if [[ "$RUNTIME_SMOKE_CLEANED" == "1" ]]; then
    return 0
  fi
  RUNTIME_SMOKE_CLEANED=1

  if [[ -n "$RUNTIME_SMOKE_SERVER_PID" ]]; then
    herdr server stop >/dev/null 2>&1 || true

    local i
    for i in $(seq 1 20); do
      if ! kill -0 "$RUNTIME_SMOKE_SERVER_PID" >/dev/null 2>&1; then
        wait "$RUNTIME_SMOKE_SERVER_PID" >/dev/null 2>&1 || true
        break
      fi
      sleep 0.1
    done

    if kill -0 "$RUNTIME_SMOKE_SERVER_PID" >/dev/null 2>&1; then
      kill "$RUNTIME_SMOKE_SERVER_PID" >/dev/null 2>&1 || true
      for i in $(seq 1 10); do
        if ! kill -0 "$RUNTIME_SMOKE_SERVER_PID" >/dev/null 2>&1; then
          break
        fi
        sleep 0.1
      done
    fi

    if kill -0 "$RUNTIME_SMOKE_SERVER_PID" >/dev/null 2>&1; then
      kill -KILL "$RUNTIME_SMOKE_SERVER_PID" >/dev/null 2>&1 || true
    fi
    wait "$RUNTIME_SMOKE_SERVER_PID" >/dev/null 2>&1 || true
    RUNTIME_SMOKE_SERVER_PID=""
  fi

  if [[ -n "$RUNTIME_SMOKE_TMP" && "${KEEP_HERDR_SMOKE_LOGS:-}" == "1" ]]; then
    log "kept smoke logs in $RUNTIME_SMOKE_TMP"
  fi
}

cleanup_runtime_and_tmp() {
  local status=$?
  cleanup_runtime_smoke
  cleanup_verify_tmp
  return "$status"
}

# Assert that `herdr <group> <cmd>` exists, tolerating both help renderings.
#
# Through 0.7.x each group's --help spelled its subcommands out as usage lines
# ("herdr workspace create --cwd <path> ..."), so a literal '<group> <cmd>' grep
# matched. 0.8.0 replaced that with a clap-style two-column table:
#
#   Usage: herdr workspace [COMMAND]
#   Commands:
#     create           Create a workspace
#
# The subcommands are all still there, but the literal grep stopped matching and
# failed the image build on a pure formatting change. Match EITHER rendering so
# this gate tracks capability rather than help layout.
assert_subcommand() {
  local group="$1" cmd="$2" help
  help="$(herdr "$group" --help 2>&1 || true)"
  grep -qE "(^|[^[:alnum:]_-])${group}[[:space:]]+${cmd}([[:space:]]|$)|^[[:space:]]+${cmd}([[:space:]]|$)" <<<"$help" \
    || fail "herdr ${group} ${cmd} CLI is not available"
}

require_herdr() {
  command -v herdr >/dev/null 2>&1 || fail "herdr is not on PATH"

  local version help
  version="$(herdr --version 2>&1)"
  log "$version"
  case "$version" in
    *"$EXPECTED_VERSION"*) ;;
    *) fail "expected Herdr version $EXPECTED_VERSION, got: $version" ;;
  esac

  help="$(herdr --help 2>&1 || true)"
  grep -q 'integration <subcommand>' <<<"$help" \
    || fail "herdr --help does not list integration support"

  assert_subcommand workspace create
  assert_subcommand agent start
  assert_subcommand pane read
  assert_subcommand session list
  herdr status --json >"$VERIFY_TMP/herdr-status.json"
  herdr integration status >"$VERIFY_TMP/herdr-integration-status.txt"
}

wait_for_server() {
  local tmp="$1"
  local i
  for i in $(seq 1 100); do
    if herdr status server --json 2>"$tmp/herdr-status-server.err" \
      | tee "$tmp/herdr-status-server.json" \
      | grep -q '"running":true'; then
      return 0
    fi
    sleep 0.1
  done
  cat "$tmp/herdr-status-server.err" >&2 2>/dev/null || true
  cat "$tmp/herdr-status-server.json" >&2 2>/dev/null || true
  return 1
}

read_pane_until() {
  local pane="$1"
  local token="$2"
  local out_file="$3"
  local i

  for ((i = 1; i <= 50; i++)); do
    herdr pane read "$pane" --source recent --lines 50 >"$out_file" || true
    if grep -q "$token" "$out_file"; then
      return 0
    fi
    sleep 0.2
  done

  cat "$out_file" >&2 2>/dev/null || true
  return 1
}

# Print the first pane id in a Herdr JSON response file.
pane_id_from() {
  sed -n 's/.*"pane_id":"\([^"]*\)".*/\1/p' "$1" | head -n 1
}

runtime_smoke() {
  local tmp server_pid
  tmp="$VERIFY_TMP/smoke"
  RUNTIME_SMOKE_TMP="$tmp"
  export HOME="$tmp/home"
  export XDG_CONFIG_HOME="$HOME/.config"
  mkdir -p "$tmp" "$HOME" "$XDG_CONFIG_HOME"

  herdr server >"$tmp/server.log" 2>&1 &
  server_pid="$!"
  RUNTIME_SMOKE_SERVER_PID="$server_pid"

  trap cleanup_runtime_and_tmp EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM

  wait_for_server "$tmp" || {
    sed -n '1,160p' "$tmp/server.log" >&2 || true
    fail "Herdr server did not become ready"
  }

  herdr session list --json >"$tmp/herdr-session-list.json"
  herdr workspace list >"$tmp/herdr-workspace-list.txt"
  herdr workspace create --cwd "$tmp" --label daax-herdr-smoke --no-focus \
    >"$tmp/herdr-workspace-create.txt"

  # Two panes side by side, each running its own command. Since Herdr 0.8
  # `agent start` only launches real agent CLIs, which need credentials, so the
  # smoke drives plain panes. The shell computes each token, so matching it
  # proves the command ran rather than that it was echoed at the prompt.
  local first second
  first="$(pane_id_from "$tmp/herdr-workspace-create.txt")"
  [[ -n "$first" ]] || fail "herdr workspace create did not report a pane id"
  herdr pane split --pane "$first" --direction right --cwd "$tmp" --no-focus \
    >"$tmp/herdr-pane-split.txt"
  second="$(pane_id_from "$tmp/herdr-pane-split.txt")"
  [[ -n "$second" ]] || fail "herdr pane split did not report a pane id"

  # shellcheck disable=SC2016
  herdr pane run "$first" 'echo "FIRST_$((40 + 2))"' >"$tmp/herdr-pane-run-first.txt"
  # shellcheck disable=SC2016
  herdr pane run "$second" 'echo "SECOND_$((40 + 2))"' >"$tmp/herdr-pane-run-second.txt"

  herdr agent list >"$tmp/herdr-agent-list.txt"
  herdr pane list >"$tmp/herdr-pane-list.txt"

  read_pane_until "$first" FIRST_42 "$tmp/herdr-pane-read-first.txt" \
    || fail "first pane output was not readable through Herdr"
  read_pane_until "$second" SECOND_42 "$tmp/herdr-pane-read-second.txt" \
    || fail "second pane output was not readable through Herdr"

  herdr server stop >"$tmp/herdr-server-stop.txt"
  wait "$server_pid" >/dev/null 2>&1 || true
  RUNTIME_SMOKE_SERVER_PID=""
  trap cleanup_verify_tmp EXIT
  trap - INT TERM
}

require_herdr

case "$MODE" in
  build|basic)
    log "basic verification passed"
    ;;
  runtime|smoke|e2e)
    runtime_smoke
    log "runtime smoke passed"
    ;;
  *)
    fail "unknown mode: $MODE"
    ;;
esac
