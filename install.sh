#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
LOG_FILE="${LOG_FILE:-$(dirname "$0")/install.log}"
: >"$LOG_FILE"
exec >>"$LOG_FILE" 2>&1
printf '[%s] install wrapper start\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"

if [ -f .env.example ] && [ ! -f .env ]; then
  printf '[%s] copying .env.example to .env\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  cp .env.example .env
fi

bash INSTALL.sh
