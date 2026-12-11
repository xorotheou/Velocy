#!/usr/bin/env bash
# VeloCY V4.5 permanent port allocator.
# Source this file, then call ensure_velocy45_ports.
set -Eeuo pipefail

if [ -z "${ROOT_DIR:-}" ]; then
  ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
fi
RUNTIME_DIR="${RUNTIME_DIR:-$ROOT_DIR/.runtime}"
PORT_CONFIG="${PORT_CONFIG:-$RUNTIME_DIR/velocy45_ports.env}"
PORT_SCAN_START="${PORT_SCAN_START:-9443}"
PORT_SCAN_END="${PORT_SCAN_END:-9498}"
# Avoid known local app/server ports from earlier VeloCY/BusCy/dev work.
RESERVED_PORTS="22 53 631 3000 3002 3003 3210 4172 4173 4174 4377 5174 5175 5190 5191 7070 7071 8001 8002 8003 8004 8011 8012 8099 8083 9121 9122 9131 9141 9142 11434 13002 18000 18080 24678 36457"

is_reserved_port() {
  local port="$1"
  case " $RESERVED_PORTS " in
    *" $port "*) return 0 ;;
    *) return 1 ;;
  esac
}

port_in_use() {
  local port="$1"
  python3 - "$port" <<'PY'
import socket, sys
port = int(sys.argv[1])
with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
    s.settimeout(0.25)
    sys.exit(0 if s.connect_ex(("127.0.0.1", port)) == 0 else 1)
PY
}

find_free_port_pair() {
  local backend frontend
  for backend in $(seq "$PORT_SCAN_START" 2 "$PORT_SCAN_END"); do
    frontend=$((backend + 1))
    if [ "$frontend" -gt "$PORT_SCAN_END" ]; then
      break
    fi
    is_reserved_port "$backend" && continue
    is_reserved_port "$frontend" && continue
    port_in_use "$backend" && continue
    port_in_use "$frontend" && continue
    printf '%s %s\n' "$backend" "$frontend"
    return 0
  done
  return 1
}

ensure_velocy45_ports() {
  mkdir -p "$RUNTIME_DIR"
  if [ -f "$PORT_CONFIG" ]; then
    # shellcheck disable=SC1090
    . "$PORT_CONFIG"
  fi

  if [ -n "${VELOCY45_BACKEND_PORT:-}" ] && [ -n "${VELOCY45_FRONTEND_PORT:-}" ]; then
    export VELOCY45_BACKEND_PORT VELOCY45_FRONTEND_PORT
    export VELOCY45_PORT_CONFIG="$PORT_CONFIG"
    return 0
  fi

  local pair backend frontend
  pair="$(find_free_port_pair)" || {
    echo "VeloCY V4.5 could not find a free permanent port pair in ${PORT_SCAN_START}-${PORT_SCAN_END}." >&2
    return 1
  }
  backend="${pair%% *}"
  frontend="${pair##* }"
  cat > "$PORT_CONFIG" <<CFG
# VeloCY V4.5 permanent local ports.
# Created automatically. Keep this file to keep the same app URLs.
VELOCY45_BACKEND_PORT=$backend
VELOCY45_FRONTEND_PORT=$frontend
CFG
  export VELOCY45_BACKEND_PORT="$backend"
  export VELOCY45_FRONTEND_PORT="$frontend"
  export VELOCY45_PORT_CONFIG="$PORT_CONFIG"
}

check_velocy45_ports_free_for_start() {
  local busy=""
  for port in "$VELOCY45_BACKEND_PORT" "$VELOCY45_FRONTEND_PORT"; do
    if port_in_use "$port"; then
      busy="$busy $port"
    fi
  done
  if [ -n "$busy" ]; then
    echo "VeloCY V4.5 permanent port(s) already in use:$busy" >&2
    echo "Stop the process using them, or remove $PORT_CONFIG to let VeloCY V4.5 choose a new permanent pair." >&2
    return 1
  fi
}

if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  ensure_velocy45_ports
  printf 'VELOCY45_BACKEND_PORT=%s\n' "$VELOCY45_BACKEND_PORT"
  printf 'VELOCY45_FRONTEND_PORT=%s\n' "$VELOCY45_FRONTEND_PORT"
  printf 'VELOCY45_PORT_CONFIG=%s\n' "$VELOCY45_PORT_CONFIG"
fi
