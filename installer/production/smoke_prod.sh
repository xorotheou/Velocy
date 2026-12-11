#!/usr/bin/env bash
set -Eeuo pipefail
DOMAIN="${1:-}"
BACKEND_PORT="${2:-9443}"
RELEASE_DIR="${3:-.}"
ROOT="${DOMAIN:+https://$DOMAIN}"
if [ -z "$ROOT" ]; then
  ROOT="http://127.0.0.1"
fi
LOG_DIR="$RELEASE_DIR/.runtime/logs"
mkdir -p "$LOG_DIR"
LOG_FILE="$LOG_DIR/prod_smoke.log"
: >"$LOG_FILE"
exec >>"$LOG_FILE" 2>&1

printf '[%s] smoke start\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
trap 'printf "[%s] smoke exit status=%s\n" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$?"' EXIT

echo "[smoke] checking backend health"
curl -fsS "http://127.0.0.1:${BACKEND_PORT}/health" >/dev/null
echo "[smoke] checking api health alias"
curl -fsS "http://127.0.0.1:${BACKEND_PORT}/api/health" >/dev/null

echo "[smoke] checking root page or built frontend"
if curl -fsS "$ROOT/" >/dev/null 2>&1; then
  echo "[smoke] root page reachable via $ROOT"
elif [ -f "$RELEASE_DIR/frontend/dist/index.html" ]; then
  echo "[smoke] built frontend present at $RELEASE_DIR/frontend/dist/index.html"
else
  echo "[smoke] FAIL: no reachable root page and no built frontend found"
  exit 1
fi

echo "[smoke] checking routes api via reverse proxy if present"
if curl -fsS "$ROOT/api/routes" >/dev/null 2>&1; then
  echo "[smoke] reverse proxy API OK"
else
  curl -fsS "http://127.0.0.1:${BACKEND_PORT}/api/routes" >/dev/null
  echo "[smoke] backend API OK directly"
fi

echo "[smoke] PASS"
echo "[smoke] log: $LOG_FILE"
