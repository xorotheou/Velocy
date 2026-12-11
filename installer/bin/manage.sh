#!/usr/bin/env bash
set -Eeuo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
FRONTEND_DIR="$ROOT_DIR/frontend"
BACKEND_DIR="$ROOT_DIR/backend"
RUNTIME_DIR="$ROOT_DIR/.runtime"

# Allocate and persist VeloCY V4.5's own permanent ports before doing anything else.
# This makes v.3 independent from VeloCY 1/2 and other local apps.
# shellcheck disable=SC1091
. "$ROOT_DIR/installer/bin/velocy45_ports.sh"
ensure_velocy45_ports
BACKEND_PORT="$VELOCY45_BACKEND_PORT"
FRONTEND_PORT="$VELOCY45_FRONTEND_PORT"

VENV_PY="$RUNTIME_DIR/venv/bin/python"
if [ ! -x "$VENV_PY" ]; then
  VENV_PY="$(command -v python3 || true)"
fi
if [ -z "$VENV_PY" ] || [ ! -x "$VENV_PY" ]; then
  echo "Python 3 was not found. Run INSTALL.sh after installing Python 3." >&2
  exit 1
fi
LOG_DIR="${LOG_DIR:-$ROOT_DIR/.runtime/logs}"
LOG_FILE="${LOG_FILE:-$LOG_DIR/velocy45.log}"
BACKEND_LOG_FILE="${BACKEND_LOG_FILE:-$LOG_DIR/backend.log}"
FRONTEND_LOG_FILE="${FRONTEND_LOG_FILE:-$LOG_DIR/frontend.log}"
STATUS_LOG_FILE="${STATUS_LOG_FILE:-$LOG_DIR/status.log}"
mkdir -p "$RUNTIME_DIR/logs" "$LOG_DIR"
exec > >(tee -a "$LOG_FILE") 2>&1

log() {
  printf '[%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"
}

process_snapshot() {
  local label="$1"
  shift || true
  log "$label"
  if command -v ps >/dev/null 2>&1 && [ "$#" -gt 0 ]; then
    ps -o pid,ppid,etime,cmd -p "$@" 2>/dev/null || true
  fi
}

port_snapshot() {
  log "port snapshot for VeloCY V4.5 ports backend=$BACKEND_PORT frontend=$FRONTEND_PORT"
  if command -v ss >/dev/null 2>&1; then
    ss -ltnp "( sport = :$BACKEND_PORT or sport = :$FRONTEND_PORT )" 2>/dev/null || true
  fi
}

reset_logs() {
  : >"$LOG_FILE"
  : >"$BACKEND_LOG_FILE"
  : >"$FRONTEND_LOG_FILE"
  : >"$STATUS_LOG_FILE"
}

write_status() {
  {
    printf 'app=VeloCY V4.5\n'
    printf 'timestamp=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    printf 'backend_port=%s\n' "$BACKEND_PORT"
    printf 'frontend_port=%s\n' "$FRONTEND_PORT"
    printf 'port_config=%s\n' "$VELOCY45_PORT_CONFIG"
    printf 'backend_pid=%s\n' "$(cat "$RUNTIME_DIR/backend.pid" 2>/dev/null || true)"
    printf 'frontend_pid=%s\n' "$(cat "$RUNTIME_DIR/frontend.pid" 2>/dev/null || true)"
    printf 'run_log=%s\n' "$LOG_FILE"
    printf 'backend_log=%s\n' "$BACKEND_LOG_FILE"
    printf 'frontend_log=%s\n' "$FRONTEND_LOG_FILE"
    printf 'status=%s\n' "${1:-unknown}"
  } >"$STATUS_LOG_FILE"
}

trap 'log "error at line $LINENO: ${BASH_COMMAND:-unknown}"' ERR
trap 'log "manage exit status=$?"' EXIT

launch_detached() {
  local pid_file="$1"
  local log_file="$2"
  shift 2
  setsid bash -c 'echo $$ > "$1"; shift; exec "$@"' bash "$pid_file" "$@" >> "$log_file" 2>&1 < /dev/null &
}

pid_is_running() {
  local pid_file="$1"
  if [ ! -f "$pid_file" ]; then
    return 1
  fi
  local pid
  pid="$(cat "$pid_file" 2>/dev/null || true)"
  if [ -z "$pid" ] || ! ps -p "$pid" > /dev/null 2>&1; then
    rm -f "$pid_file"
    return 1
  fi
  return 0
}

wait_for_pid() {
  local pid_file="$1"
  local attempts="${2:-20}"
  local i
  for ((i=0; i<attempts; i++)); do
    if pid_is_running "$pid_file"; then
      return 0
    fi
    sleep 0.25
  done
  return 1
}

wait_for_http() {
  local url="$1"
  local attempts="${2:-40}"
  local i
  for ((i=0; i<attempts; i++)); do
    if "$VENV_PY" - "$url" <<'PY'
import sys
from urllib.request import urlopen
url = sys.argv[1]
try:
    with urlopen(url, timeout=1.0) as resp:
        sys.exit(0 if 200 <= resp.status < 500 else 1)
except Exception:
    sys.exit(1)
PY
    then
      return 0
    fi
    sleep 0.25
  done
  return 1
}

stop_proc() {
  local pid_file="$1"
  if [ -f "$pid_file" ]; then
    local pid
    pid="$(cat "$pid_file" 2>/dev/null || true)"
    if [ -n "$pid" ]; then
      kill "$pid" >/dev/null 2>&1 || true
      sleep 0.5
      kill -9 "$pid" >/dev/null 2>&1 || true
    fi
    rm -f "$pid_file"
  fi
}

stop_all() {
  stop_proc "$RUNTIME_DIR/backend.pid"
  stop_proc "$RUNTIME_DIR/frontend.pid"
  # Only kill processes whose command path belongs to this exact v.3 folder.
  pkill -f "$BACKEND_DIR/start.sh" || true
  pkill -f "$ROOT_DIR/installer/bin/frontend_server.py" || true
  write_status "stopped"
  port_snapshot
  log "stop_all complete"
}

start_backend() {
  log "starting backend on port $BACKEND_PORT"
  launch_detached "$RUNTIME_DIR/backend.pid" "$RUNTIME_DIR/logs/backend.log" \
    env HOST="0.0.0.0" PORT="$BACKEND_PORT" LOG_DIR="$RUNTIME_DIR/logs" \
    VELOCY45_BACKEND_PORT="$BACKEND_PORT" VELOCY45_FRONTEND_PORT="$FRONTEND_PORT" \
    "$BACKEND_DIR/start.sh"
  wait_for_pid "$RUNTIME_DIR/backend.pid" 40 || true
  if pid_is_running "$RUNTIME_DIR/backend.pid"; then
    process_snapshot "backend launch pid=$(cat "$RUNTIME_DIR/backend.pid")" "$(cat "$RUNTIME_DIR/backend.pid")"
  fi
}

start_frontend() {
  log "starting frontend on port $FRONTEND_PORT"
  if [ -d "$FRONTEND_DIR/dist" ]; then
    launch_detached "$RUNTIME_DIR/frontend.pid" "$RUNTIME_DIR/logs/frontend.log" \
      env VELOCY45_BACKEND_PORT="$BACKEND_PORT" VELOCY45_FRONTEND_PORT="$FRONTEND_PORT" \
      VELOCY45_BACKEND_HOST="127.0.0.1" VELOCY45_FRONTEND_HOST="0.0.0.0" \
      "$VENV_PY" "$ROOT_DIR/installer/bin/frontend_server.py"
  else
    launch_detached "$RUNTIME_DIR/frontend.pid" "$RUNTIME_DIR/logs/frontend.log" \
      bash -lc 'cd "$1" && exec npm run dev -- --host 0.0.0.0 --port "$2"' bash "$FRONTEND_DIR" "$FRONTEND_PORT"
  fi
  wait_for_pid "$RUNTIME_DIR/frontend.pid" 40 || true
  if pid_is_running "$RUNTIME_DIR/frontend.pid"; then
    process_snapshot "frontend launch pid=$(cat "$RUNTIME_DIR/frontend.pid")" "$(cat "$RUNTIME_DIR/frontend.pid")"
  fi
}

status_proc() {
  local name="$1"
  local pid_file="$2"
  if pid_is_running "$pid_file"; then
    echo "$name pid: $(cat "$pid_file")"
  else
    echo "$name pid: stopped"
  fi
}

start_stack() {
  reset_logs
  log "VeloCY V4.5 permanent port config: $VELOCY45_PORT_CONFIG"
  log "backend port: $BACKEND_PORT"
  log "frontend port: $FRONTEND_PORT"
  log "run log: $LOG_FILE"
  log "backend log: $BACKEND_LOG_FILE"
  log "frontend log: $FRONTEND_LOG_FILE"
  log "status log: $STATUS_LOG_FILE"
  log "start requested"
  stop_all
  if ! check_velocy45_ports_free_for_start; then
    write_status "port_conflict"
    exit 1
  fi
  start_backend
  if ! wait_for_pid "$RUNTIME_DIR/backend.pid" || ! wait_for_http "http://127.0.0.1:$BACKEND_PORT/health" 80; then
    stop_proc "$RUNTIME_DIR/backend.pid"
    write_status "backend_failed"
    log "backend failed to start; see $RUNTIME_DIR/logs/backend.log"
    echo "VeloCY V4.5 backend failed to start; see $RUNTIME_DIR/logs/backend.log" >&2
    exit 1
  fi
  start_frontend
  if ! wait_for_pid "$RUNTIME_DIR/frontend.pid" || ! wait_for_http "http://127.0.0.1:$FRONTEND_PORT" 80; then
    stop_proc "$RUNTIME_DIR/frontend.pid"
    stop_proc "$RUNTIME_DIR/backend.pid"
    write_status "frontend_failed"
    log "frontend failed to start; see $RUNTIME_DIR/logs/frontend.log"
    echo "VeloCY V4.5 frontend failed to start; see $RUNTIME_DIR/logs/frontend.log" >&2
    exit 1
  fi
  write_status "running"
  port_snapshot
  log "VeloCY V4.5 started: backend=http://0.0.0.0:$BACKEND_PORT frontend=http://0.0.0.0:$FRONTEND_PORT"
  echo "VeloCY V4.5 started: backend=http://0.0.0.0:$BACKEND_PORT frontend=http://0.0.0.0:$FRONTEND_PORT"
  echo "Permanent ports saved in: $VELOCY45_PORT_CONFIG"
}

case "${1:-}" in
  start)
    start_stack
    ;;
  stop)
    log "stop requested"
    stop_all
    ;;
  restart)
    log "restart requested"
    stop_all
    start_stack
    ;;
  status)
    log "status requested"
    status_proc "backend" "$RUNTIME_DIR/backend.pid"
    status_proc "frontend" "$RUNTIME_DIR/frontend.pid"
    port_snapshot
    write_status "status_checked"
    ;;
  ports)
    echo "VeloCY V4.5 backend port: $BACKEND_PORT"
    echo "VeloCY V4.5 frontend port: $FRONTEND_PORT"
    echo "Port config: $VELOCY45_PORT_CONFIG"
    ;;
  *)
    echo "usage: $0 {start|stop|restart|status|ports}" >&2
    exit 1
    ;;
esac
