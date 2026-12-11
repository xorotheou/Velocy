[Unit]
Description=VeloCY V4.5 healthcheck
After=velocy45-backend.service

[Service]
Type=oneshot
ExecStart=/bin/bash -lc 'set -euo pipefail; log_file="__APP_ROOT__/shared/logs/healthcheck.log"; printf "[%s] healthcheck start\n" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >>"$log_file"; exec /bin/bash __APP_ROOT__/current/installer/production/smoke_prod.sh "" __BACKEND_PORT__ __APP_ROOT__/shared'
