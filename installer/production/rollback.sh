#!/usr/bin/env bash
set -Eeuo pipefail
APP_ROOT="/opt/velocy45"
LOG_DIR="${LOG_DIR:-$APP_ROOT/shared/logs}"
LOG_FILE="${LOG_FILE:-$LOG_DIR/rollback.log}"
mkdir -p "$LOG_DIR"
: >>"$LOG_FILE"
exec >>"$LOG_FILE" 2>&1
printf '[%s] rollback start\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
trap 'printf "[%s] rollback exit status=%s\n" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$?"' EXIT
if [ "$(id -u)" -ne 0 ]; then
  echo "Run as root"
  exit 1
fi
if [ ! -f "$APP_ROOT/previous_release.txt" ]; then
  echo "No previous release recorded"
  exit 1
fi
PREV="$(cat "$APP_ROOT/previous_release.txt")"
if [ ! -d "$PREV" ]; then
  echo "Previous release directory missing: $PREV"
  exit 1
fi
ln -sfn "$PREV" "$APP_ROOT/current"
systemctl restart velocy45-backend.service
systemctl restart velocy45-frontend.service || true
systemctl restart nginx || true
echo "Rolled back to $PREV"
