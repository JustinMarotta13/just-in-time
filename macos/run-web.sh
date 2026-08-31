#!/bin/bash
# Host Next.js for LaunchAgent. Starts Docker Postgres only. Never deletes volumes.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WEB_DIR="$REPO_ROOT/web"
DOCKER_WAIT_SECS=180
PG_WAIT_SECS=60

export HOME="${HOME:-$(cd ~ && pwd)}"
export PATH="/usr/bin:/bin:/usr/sbin:/sbin:${HOME}/homebrew/bin:/opt/homebrew/bin:/usr/local/bin:${PATH}"

load_nvm() {
  export NVM_DIR="${HOME}/.nvm"
  if [ -s "${NVM_DIR}/nvm.sh" ]; then
    # shellcheck source=/dev/null
    . "${NVM_DIR}/nvm.sh"
  fi
}

ensure_docker_daemon() {
  if docker info >/dev/null 2>&1; then
    return 0
  fi
  open -a Docker
  local elapsed=0
  while [ "$elapsed" -lt "$DOCKER_WAIT_SECS" ]; do
    if docker info >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
    elapsed=$((elapsed + 2))
  done
  echo "Docker Desktop did not become ready within ${DOCKER_WAIT_SECS}s" >&2
  return 1
}

ensure_postgres_container() {
  # db-only compose. Never pass -v / --volumes.
  docker compose -f "$REPO_ROOT/docker-compose.yml" up -d db
}

wait_for_postgres() {
  local elapsed=0
  while [ "$elapsed" -lt "$PG_WAIT_SECS" ]; do
    if docker exec justin-time-db pg_isready -U justin -d justintime >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
    elapsed=$((elapsed + 1))
  done
  echo "Postgres in justin-time-db did not become ready within ${PG_WAIT_SECS}s" >&2
  return 1
}

start_next() {
  cd "$WEB_DIR"
  if [ ! -d node_modules ]; then
    npm install
  fi
  npx prisma generate
  exec npm run dev -- -H 127.0.0.1 -p 3000
}

load_nvm
ensure_docker_daemon
ensure_postgres_container
wait_for_postgres
start_next
