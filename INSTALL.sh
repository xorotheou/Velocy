#!/usr/bin/env bash
set -Eeuo pipefail
cd "$(dirname "$0")"
LOG_DIR="${LOG_DIR:-$(dirname "$0")/.runtime/logs}"
LOG_FILE="${LOG_FILE:-$LOG_DIR/install-wrapper.log}"
mkdir -p "$LOG_DIR"
: >>"$LOG_FILE"
exec >>"$LOG_FILE" 2>&1
printf '[%s] INSTALL start\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
trap 'printf "[%s] INSTALL exit status=%s\n" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$?"' EXIT
bash installer/install.sh
