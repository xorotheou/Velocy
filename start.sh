#!/usr/bin/env bash
set -Eeuo pipefail
cd "$(dirname "$0")"
exec bash installer/bin/manage.sh "${1:-start}"
