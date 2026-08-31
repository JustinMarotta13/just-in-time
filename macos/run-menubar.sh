#!/bin/bash
# Host menu bar check-in/out app. Talks to local Next.js; never touches Docker volumes.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$REPO_ROOT/macos/menubar/JustinTimeMenu.m"
PLIST_SRC="$REPO_ROOT/macos/menubar/Info.plist"
BIN_DIR="$REPO_ROOT/macos/bin"
APP_DIR="$BIN_DIR/JustinTimeMenu.app"
BIN="$APP_DIR/Contents/MacOS/JustinTimeMenu"
INSTALLED_APP="${HOME}/Applications/Justin Time.app"
INSTALLED_BIN="${INSTALLED_APP}/Contents/MacOS/JustinTimeMenu"
ENV_FILE="$REPO_ROOT/web/.env"

export HOME="${HOME:-$(cd ~ && pwd)}"
export PATH="/usr/bin:/bin:/usr/sbin:/sbin:${HOME}/homebrew/bin:/opt/homebrew/bin:/usr/local/bin:${PATH}"
export JUSTIN_TIME_API_URL="${JUSTIN_TIME_API_URL:-http://127.0.0.1:3000}"

load_api_key() {
  if [ -n "${EXTENSION_API_KEY:-}" ]; then
    return 0
  fi
  if [ ! -f "$ENV_FILE" ]; then
    echo "Missing $ENV_FILE (need EXTENSION_API_KEY)" >&2
    exit 1
  fi
  local line
  line="$(grep -E '^EXTENSION_API_KEY=' "$ENV_FILE" | tail -n 1 || true)"
  if [ -z "$line" ]; then
    echo "EXTENSION_API_KEY not set in $ENV_FILE" >&2
    exit 1
  fi
  line="${line#EXTENSION_API_KEY=}"
  line="${line%\"}"
  line="${line#\"}"
  export EXTENSION_API_KEY="$line"
}

register_app() {
  local app="$1"
  local lsregister="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"
  if [ -x "$lsregister" ]; then
    "$lsregister" -f "$app"
  fi
}

compile_if_needed() {
  mkdir -p "$APP_DIR/Contents/MacOS"
  cp "$PLIST_SRC" "$APP_DIR/Contents/Info.plist"
  if [ -x "$BIN" ] && [ "$BIN" -nt "$SRC" ] && [ "$BIN" -nt "$PLIST_SRC" ]; then
    return 0
  fi
  echo "Compiling Justin Time menu bar app…"
  clang -fobjc-arc -O2 -framework Cocoa -o "$BIN" "$SRC"
  codesign --force --sign - --identifier com.justin-time.menubar "$APP_DIR"
  register_app "$APP_DIR"
}

installed_bundle_current() {
  [ -x "$INSTALLED_BIN" ] || return 1
  cmp -s "$BIN" "$INSTALLED_BIN" || return 1
  cmp -s "$APP_DIR/Contents/Info.plist" "$INSTALLED_APP/Contents/Info.plist" || return 1
  return 0
}

install_app() {
  mkdir -p "${HOME}/Applications"
  if installed_bundle_current; then
    return 0
  fi
  ditto "$APP_DIR" "$INSTALLED_APP"
  codesign --force --sign - --identifier com.justin-time.menubar "$INSTALLED_APP"
  register_app "$INSTALLED_APP"
}

MENUBAR_APP_PID=""

stop_menubar_app() {
  if [ -n "${MENUBAR_APP_PID:-}" ]; then
    kill "$MENUBAR_APP_PID" 2>/dev/null || true
    MENUBAR_APP_PID=""
  fi
  pkill -x JustinTimeMenu 2>/dev/null || true
}

# Launch Services starts the .app so the agent runs as a real bundle (LSUIElement).
launch_app() {
  local log_dir="${HOME}/Library/Logs/justin-time"
  mkdir -p "$log_dir"
  trap stop_menubar_app EXIT TERM INT

  pkill -x JustinTimeMenu 2>/dev/null || true
  sleep 0.2
  unset XPC_SERVICE_NAME || true

  /usr/bin/open -g -n -a "$INSTALLED_APP" \
    --env "EXTENSION_API_KEY=${EXTENSION_API_KEY}" \
    --env "JUSTIN_TIME_API_URL=${JUSTIN_TIME_API_URL}" \
    --stdout "$log_dir/menubar.log" \
    --stderr "$log_dir/menubar.err.log"

  local i
  for i in $(seq 1 25); do
    MENUBAR_APP_PID="$(pgrep -n -x JustinTimeMenu || true)"
    if [ -n "$MENUBAR_APP_PID" ]; then
      break
    fi
    sleep 0.2
  done
  if [ -z "$MENUBAR_APP_PID" ]; then
    echo "Justin Time menu bar failed to launch via Launch Services" >&2
    exit 1
  fi
  echo "Justin Time menu bar pid=${MENUBAR_APP_PID} (Launch Services)"

  while kill -0 "$MENUBAR_APP_PID" 2>/dev/null; do
    sleep 2
  done
}

if [ "${1:-}" = "--compile-only" ]; then
  compile_if_needed
  install_app
  exit 0
fi

load_api_key
compile_if_needed
install_app
launch_app
