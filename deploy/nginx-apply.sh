#!/usr/bin/env bash
# MANUAL, operator-run. Never called by the workflow. Applies a reviewed nginx configuration with an automatic undo.
#
#   sudo deploy/nginx-apply.sh <candidate-conf> <target-conf> [snippets-dir]
#
#   candidate-conf   e.g. deploy/nginx/quickqare.conf.candidate (already merged with your live specifics)
#   target-conf      the file nginx really loads for these sites (find it with:  sudo nginx -T | grep -n 'configuration file')
#   snippets-dir     defaults to deploy/nginx/snippets → /etc/nginx/snippets
#
# Steps: back up → install snippets + candidate → `nginx -t` → reload.  If `nginx -t` fails, or the reload fails, the
# previous files are restored and nginx is left running on the OLD configuration. Nothing is deleted.
set -euo pipefail

CANDIDATE="${1:?usage: nginx-apply.sh <candidate-conf> <target-conf> [snippets-dir]}"
TARGET="${2:?usage: nginx-apply.sh <candidate-conf> <target-conf> [snippets-dir]}"
SNIPPETS_SRC="${3:-$(dirname "$0")/nginx/snippets}"
SNIPPETS_DST="${NGINX_SNIPPETS_DIR:-/etc/nginx/snippets}"

[ -f "$CANDIDATE" ] || { echo "candidate not found: $CANDIDATE" >&2; exit 1; }
[ -f "$TARGET" ]    || { echo "target not found: $TARGET (refusing to create a new live file)" >&2; exit 1; }
[ -d "$SNIPPETS_SRC" ] || { echo "snippets not found: $SNIPPETS_SRC" >&2; exit 1; }

STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="${NGINX_BACKUP_DIR:-/var/backups/nginx}/apply-$STAMP"
mkdir -p "$BACKUP/snippets"

cp -p "$TARGET" "$BACKUP/target.conf"
mkdir -p "$SNIPPETS_DST"
for f in "$SNIPPETS_SRC"/*; do
  name="$(basename "$f")"
  if [ -f "$SNIPPETS_DST/$name" ]; then cp -p "$SNIPPETS_DST/$name" "$BACKUP/snippets/$name"; else : > "$BACKUP/snippets/$name.absent"; fi
done
echo "backup: $BACKUP"

restore() {
  echo "restoring the previous configuration…" >&2
  cp -p "$BACKUP/target.conf" "$TARGET"
  for f in "$BACKUP"/snippets/*; do
    name="$(basename "$f")"
    case "$name" in
      *.absent) rm -f -- "${SNIPPETS_DST:?}/${name%.absent}" ;;
      *) cp -p "$f" "$SNIPPETS_DST/$name" ;;
    esac
  done
  nginx -t >&2 && echo "previous configuration restored and valid; nginx was not reloaded" >&2
}

cp -p "$SNIPPETS_SRC"/* "$SNIPPETS_DST"/
cp -p "$CANDIDATE" "$TARGET"

if ! nginx -t; then
  echo "nginx -t FAILED" >&2
  restore
  exit 1
fi
if ! systemctl reload nginx; then
  echo "reload FAILED" >&2
  restore
  systemctl reload nginx || true
  exit 1
fi
echo "applied and reloaded. Undo: sudo cp -p '$BACKUP/target.conf' '$TARGET' && sudo nginx -t && sudo systemctl reload nginx"
