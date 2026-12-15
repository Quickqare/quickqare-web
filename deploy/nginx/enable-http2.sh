#!/usr/bin/env bash
# Enables HTTP/2 for quickqare.in and www.quickqare.in. Run ON THE DROPLET as root, only once approved.
#
#   bash enable-http2.sh            check only: preflight + show the exact diff. Changes nothing.
#   bash enable-http2.sh --apply    backup, add the lines, nginx -t, reload, verify. Restores the backup on any failure.
#   bash enable-http2.sh --revert   remove the lines again (nginx -t, reload).
#
# The whole change is one `http2 on;` after each `listen 443 ssl;` in the website's site file. TLS settings, certificates,
# headers/CSP, locations and the api.quickqare.in vhost (API + Socket.IO) are not touched.
# SITE_FILE overrides the path; `bash enable-http2.sh --print` writes the resulting file to stdout (used for sandbox tests).
set -euo pipefail

SITE_FILE="${SITE_FILE:-/etc/nginx/sites-enabled/quickqare-web}"
BACKUP_DIR="${BACKUP_DIR:-/root}"
MODE="${1:---check}"

die() { echo "enable-http2: ERROR: $*" >&2; exit 1; }
log() { echo "enable-http2: $*"; }

[ -f "$SITE_FILE" ] || die "$SITE_FILE not found"
FILE="$(readlink -f "$SITE_FILE")"   # sites-enabled is often a symlink: edit the real file

with_http2() {
  awk '{ print }
       /^[ \t]*listen[ \t]+443[ \t]+ssl[ \t]*;/ { match($0, /^[ \t]*/); print substr($0, 1, RLENGTH) "http2 on; # qq-http2" }' "$FILE"
}
has_http2() { grep -Eq "^[[:space:]]*(http2[[:space:]]+on|listen[^#;]*[[:space:]]http2)" "$FILE"; }  # directives only, not comments
without_http2() { grep -v '# qq-http2$' "$FILE" || true; }

if [ "$MODE" = "--print" ]; then with_http2; exit 0; fi

command -v nginx >/dev/null || die "nginx is not on PATH"
nginx -V 2>&1 | grep -q -- '--with-http_v2_module' || die "this nginx was built without --with-http_v2_module"
ver="$(nginx -v 2>&1 | grep -o '[0-9]\+\.[0-9]\+\.[0-9]\+' | head -1)"
[ "$(printf '%s\n1.25.1\n' "$ver" | sort -V | head -1)" = "1.25.1" ] || die "nginx $ver is older than 1.25.1 (no 'http2 on;' directive)"

tmp="$(mktemp -d)"
trap 'rm -rf -- "${tmp:?}"' EXIT

reload_with() { # $1 = new content; restores $FILE if nginx rejects it
  local backup="$BACKUP_DIR/quickqare-web.before-http2-change.$(date +%Y%m%d-%H%M%S)"
  cp -p "$FILE" "$backup"
  log "backup: $backup"
  cat "$1" > "$FILE"
  if ! nginx -t; then cat "$backup" > "$FILE"; die "nginx -t failed; the file was restored and nginx was not reloaded"; fi
  if ! systemctl reload nginx; then cat "$backup" > "$FILE"; systemctl reload nginx || true; die "reload failed; the file was restored"; fi
  LAST_BACKUP="$backup"
}

case "$MODE" in
  --check)
    has_http2 && { log "$FILE already mentions http2; nothing to propose"; exit 0; }
    with_http2 > "$tmp/new"
    cmp -s "$FILE" "$tmp/new" && die "no 'listen 443 ssl;' line found in $FILE"
    log "nginx $ver with http_v2_module. --apply would make exactly this change to $FILE:"
    diff -u "$FILE" "$tmp/new" || true
    log "nothing was changed"
    ;;
  --apply)
    has_http2 && die "$FILE already mentions http2"
    nginx -t || die "the CURRENT configuration does not pass nginx -t; fix that first"
    with_http2 > "$tmp/new"
    cmp -s "$FILE" "$tmp/new" && die "no 'listen 443 ssl;' line found in $FILE"
    reload_with "$tmp/new"
    sleep 2
    # Verify against this machine, with the real names and certificates.
    probe() { curl -sS -m 10 -o /dev/null -w '%{http_version} %{http_code}' --resolve "$1:443:127.0.0.1" "${@:2}"; }
    bad=""
    [ "$(probe quickqare.in --http2 https://quickqare.in/ || true)" = "2 200" ] || bad="quickqare.in/ did not answer 200 over HTTP/2"
    [ -n "$bad" ] || [ "$(probe quickqare.in --http1.1 https://quickqare.in/ || true)" = "1.1 200" ] || bad="quickqare.in/ stopped answering HTTP/1.1 clients"
    [ -n "$bad" ] || [ "$(probe www.quickqare.in --http2 https://www.quickqare.in/ || true)" = "2 301" ] || bad="www.quickqare.in no longer answers 301"
    if [ -n "$bad" ]; then
      cat "$LAST_BACKUP" > "$FILE"; nginx -t && systemctl reload nginx
      die "$bad. The previous configuration was restored."
    fi
    log "HTTP/2 is on for quickqare.in and www.quickqare.in. Undo with: bash $0 --revert"
    ;;
  --revert)
    grep -q '# qq-http2$' "$FILE" || die "there is nothing from this script to revert in $FILE"
    without_http2 > "$tmp/new"
    reload_with "$tmp/new"
    log "HTTP/2 lines removed"
    ;;
  *) die "usage: $0 [--check | --apply | --revert | --print]" ;;
esac
