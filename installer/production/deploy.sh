#!/usr/bin/env bash
set -euo pipefail

APP_NAME="velocy45"
APP_ROOT="/opt/velocy45"
DEPLOY_USER="${SUDO_USER:-$USER}"
DOMAIN=""
EMAIL=""
HOST="0.0.0.0"
BACKEND_PORT="9443"
FRONTEND_PORT="9444"
SKIP_NGINX=0
ENABLE_HTTPS=0
FORCE=0
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SOURCE_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
LOG_DIR="$SOURCE_ROOT/.runtime/prod_logs"
mkdir -p "$LOG_DIR"
LOG_FILE="$LOG_DIR/deploy_${TIMESTAMP}.log"
exec > >(tee -a "$LOG_FILE") 2>&1
trap 'echo "[velocy45] deploy exit status=$?"' EXIT

usage() {
  cat <<USAGE
Usage: sudo bash installer/production/deploy.sh [options]
  --domain DOMAIN        Public domain for Nginx virtual host
  --email EMAIL          Email for Certbot
  --https                Enable HTTPS with Certbot
  --skip-nginx           Do not install/configure Nginx
  --backend-port PORT    Backend listen port (default 9443)
  --host HOST            Backend bind host (default 0.0.0.0)
  --force                Continue even if smoke checks fail
USAGE
}

while [ $# -gt 0 ]; do
  case "$1" in
    --domain) DOMAIN="$2"; shift 2 ;;
    --email) EMAIL="$2"; shift 2 ;;
    --https) ENABLE_HTTPS=1; shift ;;
    --skip-nginx) SKIP_NGINX=1; shift ;;
    --backend-port) BACKEND_PORT="$2"; shift 2 ;;
    --host) HOST="$2"; shift 2 ;;
    --force) FORCE=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown argument: $1"; usage; exit 1 ;;
  esac
done

if [ "$(id -u)" -ne 0 ]; then
  echo "This production installer must run as root."
  exit 1
fi

if [ "$ENABLE_HTTPS" -eq 1 ] && { [ -z "$DOMAIN" ] || [ -z "$EMAIL" ]; }; then
  echo "HTTPS requires --domain and --email"
  exit 1
fi

preflight() {
  echo "[velocy45] preflight"
  command -v python3 >/dev/null || { echo "python3 missing"; exit 1; }
  command -v npm >/dev/null || { echo "npm missing"; exit 1; }
  command -v systemctl >/dev/null || { echo "systemd/systemctl missing"; exit 1; }
  apt-get update
  DEBIAN_FRONTEND=noninteractive apt-get install -y rsync curl ca-certificates python3-pip python3-venv
  if [ "$SKIP_NGINX" -eq 0 ]; then
    DEBIAN_FRONTEND=noninteractive apt-get install -y nginx
  fi
}

prepare_release() {
  echo "[velocy45] preparing release"
  mkdir -p "$APP_ROOT/releases" "$APP_ROOT/shared/logs" "$APP_ROOT/shared/run" "$APP_ROOT/shared/data"
  local release_dir="$APP_ROOT/releases/$TIMESTAMP"
  mkdir -p "$release_dir"
  rsync -a --delete \
    --exclude '.git' \
    --exclude '.pytest_cache' \
    --exclude '.runtime' \
    --exclude 'frontend/node_modules' \
    --exclude 'frontend/dist' \
    "$SOURCE_ROOT/" "$release_dir/"
  printf '%s' "$release_dir"
}

build_release() {
  local release_dir="$1"
  echo "[velocy45] building release in $release_dir"
  cd "$release_dir/frontend"
  npm ci
  npm run build
  cd "$release_dir/backend"
  python3 -m venv .venv
  . .venv/bin/activate
  pip install --upgrade pip
  pip install -r requirements.txt
}

write_env() {
  local release_dir="$1"
  local cors_a="http://127.0.0.1"
  if [ -n "$DOMAIN" ]; then
    cors_a="https://$DOMAIN"
  fi
  cat > "$APP_ROOT/shared/.env" <<ENV
VELOCY45_APP_NAME=VeloCY V4.5
VELOCY45_BACKEND_PORT=$BACKEND_PORT
VELOCY45_FRONTEND_PORT=$FRONTEND_PORT
VELOCY45_CORS_ORIGINS=["$cors_a","http://${DOMAIN:-localhost}","http://127.0.0.1"]
VELOCY45_API_PREFIX=/api
ENV
  ln -sfn "$APP_ROOT/shared/.env" "$release_dir/.env"
}

install_systemd() {
  local release_dir="$1"
  sed \
    -e "s#__APP_ROOT__#$APP_ROOT#g" \
    -e "s#__RELEASE_DIR__#$release_dir#g" \
    -e "s#__BACKEND_PORT__#$BACKEND_PORT#g" \
    -e "s#__HOST__#$HOST#g" \
    "$SCRIPT_DIR/templates/velocy45-backend.service.tpl" > /etc/systemd/system/velocy45-backend.service

  sed \
    -e "s#__APP_ROOT__#$APP_ROOT#g" \
    -e "s#__RELEASE_DIR__#$release_dir#g" \
    -e "s#__BACKEND_PORT__#$BACKEND_PORT#g" \
    -e "s#__FRONTEND_PORT__#$FRONTEND_PORT#g" \
    "$SCRIPT_DIR/templates/velocy45-frontend.service.tpl" > /etc/systemd/system/velocy45-frontend.service

  sed \
    -e "s#__APP_ROOT__#$APP_ROOT#g" \
    -e "s#__RELEASE_DIR__#$release_dir#g" \
    -e "s#__BACKEND_PORT__#$BACKEND_PORT#g" \
    "$SCRIPT_DIR/templates/velocy45-healthcheck.service.tpl" > /etc/systemd/system/velocy45-healthcheck.service

  sed -e "s#__APP_ROOT__#$APP_ROOT#g" \
    "$SCRIPT_DIR/templates/velocy45-healthcheck.timer.tpl" > /etc/systemd/system/velocy45-healthcheck.timer

  systemctl daemon-reload
  systemctl enable velocy45-backend.service velocy45-frontend.service velocy45-healthcheck.timer
}

install_nginx() {
  [ "$SKIP_NGINX" -eq 1 ] && return 0
  local server_name="${DOMAIN:-_}"
  sed \
    -e "s#__SERVER_NAME__#$server_name#g" \
    -e "s#__BACKEND_PORT__#$BACKEND_PORT#g" \
    -e "s#__APP_ROOT__#$APP_ROOT#g" \
    "$SCRIPT_DIR/templates/velocy45.nginx.conf.tpl" > /etc/nginx/sites-available/velocy45.conf
  ln -sfn /etc/nginx/sites-available/velocy45.conf /etc/nginx/sites-enabled/velocy45.conf
  rm -f /etc/nginx/sites-enabled/default
  nginx -t
  systemctl enable nginx
  systemctl restart nginx
  if [ "$ENABLE_HTTPS" -eq 1 ]; then
    DEBIAN_FRONTEND=noninteractive apt-get install -y certbot python3-certbot-nginx
    certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$EMAIL" --redirect
  fi
}

activate_release() {
  local release_dir="$1"
  if [ -L "$APP_ROOT/current" ]; then
    readlink -f "$APP_ROOT/current" > "$APP_ROOT/previous_release.txt" || true
  fi
  ln -sfn "$release_dir" "$APP_ROOT/current"
  chown -R "$DEPLOY_USER":"$DEPLOY_USER" "$APP_ROOT"
  systemctl restart velocy45-backend.service
  systemctl restart velocy45-frontend.service
  systemctl restart velocy45-healthcheck.timer
}

smoke() {
  local release_dir="$1"
  echo "[velocy45] smoke"
  VELOCY45_SMOKE_PORT="$BACKEND_PORT" python3 "$release_dir/smoke_test.py"
  bash "$SCRIPT_DIR/smoke_prod.sh" "$DOMAIN" "$BACKEND_PORT" "$release_dir"
}

rollback() {
  echo "[velocy45] rollback"
  if [ -f "$APP_ROOT/previous_release.txt" ]; then
    local prev
    prev="$(cat "$APP_ROOT/previous_release.txt")"
    if [ -n "$prev" ] && [ -d "$prev" ]; then
      ln -sfn "$prev" "$APP_ROOT/current"
      systemctl restart velocy45-backend.service || true
      systemctl restart velocy45-frontend.service || true
      systemctl restart nginx || true
      echo "Rolled back to $prev"
    fi
  fi
}

main() {
  preflight
  local release_dir
  release_dir="$(prepare_release)"
  build_release "$release_dir"
  write_env "$release_dir"
  install_systemd "$release_dir"
  install_nginx
  if ! activate_release "$release_dir"; then
    [ "$FORCE" -eq 1 ] || rollback
    exit 1
  fi
  if ! smoke "$release_dir"; then
    [ "$FORCE" -eq 1 ] || rollback
    exit 1
  fi
  echo "[velocy45] deployment complete"
  echo "[velocy45] log: $LOG_FILE"
}

main "$@"
