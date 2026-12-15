#!/usr/bin/env bash
# Backs up the CURRENT nginx configuration before any change. Read-only with respect to nginx itself.
#   sudo deploy/nginx-backup.sh      → /var/backups/nginx/nginx-<timestamp>.tar.gz (+ the effective config dump)
set -euo pipefail
DEST="${NGINX_BACKUP_DIR:-/var/backups/nginx}"
TS="$(date +%Y%m%d-%H%M%S)"
mkdir -p "$DEST"
tar -czf "$DEST/nginx-$TS.tar.gz" -C / etc/nginx
nginx -T > "$DEST/nginx-$TS.effective.conf" 2>&1 || true   # the configuration nginx is actually using, includes resolved
chmod 600 "$DEST/nginx-$TS.tar.gz" "$DEST/nginx-$TS.effective.conf"
echo "backup written: $DEST/nginx-$TS.tar.gz and $DEST/nginx-$TS.effective.conf"
echo "restore:  sudo tar -xzf $DEST/nginx-$TS.tar.gz -C / && sudo nginx -t && sudo systemctl reload nginx"
