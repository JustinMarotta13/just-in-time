#!/bin/bash
# Install the host LaunchAgent and remove ONLY the web container.
# Never deletes Docker volumes.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LABEL="com.justin-time.web"
PLIST_TEMPLATE="$REPO_ROOT/macos/com.justin-time.web.plist.template"
PLIST_DST="${HOME}/Library/LaunchAgents/${LABEL}.plist"
MENUBAR_LABEL="com.justin-time.menubar"
MENUBAR_PLIST_TEMPLATE="$REPO_ROOT/macos/com.justin-time.menubar.plist.template"
MENUBAR_PLIST_DST="${HOME}/Library/LaunchAgents/${MENUBAR_LABEL}.plist"
UID_NUM="$(id -u)"

render_plist() {
  local template="$1"
  local dest="$2"
  sed -e "s|__REPO_ROOT__|${REPO_ROOT}|g" -e "s|__HOME__|${HOME}|g" "$template" >"$dest"
}

remove_web_container_only() {
  if ! docker info >/dev/null 2>&1; then
    echo "Docker is not running; skipping web container removal."
    return 0
  fi
  if docker ps -a --format '{{.Names}}' | grep -qx 'justin-time'; then
    echo "Stopping and removing web container justin-time (volumes untouched)."
    docker stop justin-time >/dev/null
    docker rm justin-time >/dev/null
  else
    echo "Web container justin-time is not present."
  fi
}

assert_volumes_present() {
  local required="time_postgres_data time_justin-time_node_modules time_justin-time_next"
  local name
  for name in $required; do
    if ! docker volume inspect "$name" >/dev/null 2>&1; then
      echo "ERROR: expected volume missing: $name" >&2
      exit 1
    fi
  done
  echo "Preserved Docker volumes: $required"
}

install_agent() {
  local template="$1"
  local dst="$2"
  local label="$3"
  mkdir -p "${HOME}/Library/LaunchAgents"
  mkdir -p "${HOME}/Library/Logs/justin-time"
  render_plist "$template" "$dst"
  launchctl bootout "gui/${UID_NUM}" "$dst" >/dev/null 2>&1 || true
  launchctl bootstrap "gui/${UID_NUM}" "$dst"
  echo "LaunchAgent ${label} installed and started."
}

compile_menubar() {
  chmod +x "$REPO_ROOT/macos/run-menubar.sh"
  echo "Compiling menu bar app…"
  "$REPO_ROOT/macos/run-menubar.sh" --compile-only
}

prepare_web() {
  export NVM_DIR="${HOME}/.nvm"
  if [ -s "${NVM_DIR}/nvm.sh" ]; then
    # shellcheck source=/dev/null
    . "${NVM_DIR}/nvm.sh"
  fi
  cd "$REPO_ROOT/web"
  npm install
  npx prisma generate
}

chmod +x "$REPO_ROOT/macos/run-web.sh"
remove_web_container_only
assert_volumes_present
docker compose -f "$REPO_ROOT/docker-compose.yml" up -d db
prepare_web
compile_menubar
install_agent "$PLIST_TEMPLATE" "$PLIST_DST" "$LABEL"
install_agent "$MENUBAR_PLIST_TEMPLATE" "$MENUBAR_PLIST_DST" "$MENUBAR_LABEL"
echo "App: http://localhost:3000  Menu bar: clock icon  Logs: ~/Library/Logs/justin-time/"
