#!/usr/bin/env bash
set -Eeuo pipefail
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"
LOG_DIR="${LOG_DIR:-$ROOT_DIR/.runtime/logs}"
LOG_FILE="${LOG_FILE:-$LOG_DIR/install.log}"
mkdir -p "$LOG_DIR"
: >>"$LOG_FILE"
exec >>"$LOG_FILE" 2>&1
printf '[%s] installer start\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
trap 'printf "[%s] installer exit status=%s\n" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$?"' EXIT
bash installer/bin/velocy45_ports.sh
# shellcheck disable=SC1091
. .runtime/velocy45_ports.env
export VELOCY45_BACKEND_PORT VELOCY45_FRONTEND_PORT
python3 installer/cli_installer.py install-app
