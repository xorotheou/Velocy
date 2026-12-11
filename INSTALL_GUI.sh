#!/usr/bin/env bash
set -Eeuo pipefail
cd "$(dirname "$0")"
LOG_DIR="${LOG_DIR:-$(dirname "$0")/.runtime/logs}"
LOG_FILE="${LOG_FILE:-$LOG_DIR/install-gui.log}"
mkdir -p "$LOG_DIR"
: >>"$LOG_FILE"
exec >>"$LOG_FILE" 2>&1
printf '[%s] INSTALL_GUI start\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
trap 'printf "[%s] INSTALL_GUI exit status=%s\n" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$?"' EXIT
python3 installer/gui_installer.py
