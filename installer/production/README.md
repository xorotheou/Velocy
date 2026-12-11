# VeloCY V4.5 Production Installer

One-command production deployment for Ubuntu/Debian servers with:
- Nginx reverse proxy
- optional HTTPS via Certbot
- systemd services
- release-based rollback
- structured install/smoke logs
- health checks

Primary command:
```bash
sudo bash installer/production/deploy.sh --domain yourdomain.com --email you@example.com --https
```

Without a domain yet:
```bash
sudo bash installer/production/deploy.sh --host 0.0.0.0 --skip-nginx
```
