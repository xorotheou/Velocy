#!/usr/bin/env bash
set -Eeuo pipefail

cd "$(dirname "$0")"

PORT="${PORT:-9443}"
HOST="${HOST:-0.0.0.0}"
LOG_DIR="${LOG_DIR:-$(dirname "$0")/../.runtime/logs}"
LOG_FILE="${LOG_FILE:-$LOG_DIR/backend.log}"
PID_FILE="${PID_FILE:-$(dirname "$0")/.backend.pid}"

REQ_HASH_FILE=".venv/.requirements.sha256"
REQ_HASH="$(sha256sum requirements.txt | awk '{print $1}')"

mkdir -p "$LOG_DIR"
: >"$LOG_FILE"
exec >>"$LOG_FILE" 2>&1

log() {
  printf '[%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"
}

trap 'log "error at line $LINENO: ${BASH_COMMAND:-unknown}"' ERR

kill_port() {
  local port="$1"
  if command -v lsof >/dev/null 2>&1; then
    local pids
    pids="$(lsof -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null || true)"
    if [ -n "$pids" ]; then
      log "killing stale listeners on port $port: $pids"
      kill $pids >/dev/null 2>&1 || true
      sleep 1
      kill -9 $pids >/dev/null 2>&1 || true
    fi
  fi
}

cleanup() {
  local status="${1:-0}"
  trap - EXIT INT TERM
  if [ -f "$PID_FILE" ]; then
    local pid
    pid="$(cat "$PID_FILE" 2>/dev/null || true)"
    if [ -n "$pid" ]; then
      kill "$pid" >/dev/null 2>&1 || true
      sleep 1
      kill -9 "$pid" >/dev/null 2>&1 || true
    fi
    rm -f "$PID_FILE"
  fi
  kill_port "$PORT"
  log "backend shutdown complete (exit $status)"
  exit "$status"
}
trap 'cleanup $?' EXIT INT TERM

has_global_deps() {
  python3 - <<'PY' >/dev/null 2>&1
import importlib.util, sys
mods = ["fastapi", "uvicorn", "pydantic", "pydantic_settings", "geopy", "httpx"]
sys.exit(0 if all(importlib.util.find_spec(m) is not None for m in mods) else 1)
PY
}

VENV_DIR=".venv"
VENV_PY="$VENV_DIR/bin/python"

if has_global_deps; then
  PYTHON_BIN="python3"
else
  log "global backend dependencies missing; using local virtualenv"
  if [ ! -x "$VENV_PY" ] || ! "$VENV_PY" -m pip --version >/dev/null 2>&1; then
    if [ -d "$VENV_DIR" ]; then
      log "repairing backend virtualenv"
      python3 -m venv --clear "$VENV_DIR"
    else
      log "creating backend virtualenv"
      python3 -m venv "$VENV_DIR"
    fi
  fi

  if ! "$VENV_PY" -m pip --version >/dev/null 2>&1; then
    log "bootstrapping pip in backend virtualenv"
    "$VENV_PY" -m ensurepip --upgrade
  fi

  if ! "$VENV_PY" - <<'PY2' >/dev/null 2>&1
import importlib.util, sys
mods = ["fastapi", "uvicorn", "pydantic", "pydantic_settings", "geopy", "httpx"]
sys.exit(0 if all(importlib.util.find_spec(m) is not None for m in mods) else 1)
PY2
  then
    log "installing backend dependencies from requirements.txt"
    "$VENV_PY" -m pip install -r requirements.txt
    printf '%s' "$REQ_HASH" > "$REQ_HASH_FILE"
  elif [ ! -f "$REQ_HASH_FILE" ] || [ "$(cat "$REQ_HASH_FILE" 2>/dev/null)" != "$REQ_HASH" ]; then
    log "requirements changed; reinstalling backend dependencies"
    "$VENV_PY" -m pip install -r requirements.txt
    printf '%s' "$REQ_HASH" > "$REQ_HASH_FILE"
  fi
  PYTHON_BIN="$VENV_PY"
fi

log "starting backend on http://${HOST}:${PORT}"
printf '%s\n' "$$" >"$PID_FILE"

UVICORN_RELOAD="${UVICORN_RELOAD:-0}"
UVICORN_ARGS=(main:app --host "$HOST" --port "$PORT")
if [ "$UVICORN_RELOAD" = "1" ] || [ "$UVICORN_RELOAD" = "true" ]; then
  UVICORN_ARGS+=(--reload)
fi

exec "$PYTHON_BIN" -m uvicorn "${UVICORN_ARGS[@]}"
