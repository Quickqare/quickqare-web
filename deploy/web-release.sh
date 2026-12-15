#!/usr/bin/env bash
# Versioned, atomic release management for the QuickQare website on the droplet.
#
#   WEB_ROOT/
#     releases/<id>/            one directory per release (never edited after activation)
#     releases/<id>.incoming/   being uploaded (never served)
#     dist -> releases/<id>     what nginx serves (root /var/www/quickqare-web/dist) — switched atomically
#     CURRENT, PREVIOUS         release ids (text files)
#
# Commands (all take the deploy lock, so two deployments can never interleave):
#   prepare  <id>                 make an empty incoming directory for the upload
#   activate <id>                 validate the uploaded release and switch `dist` to it
#   rollback [id]                 switch back to PREVIOUS (or to a named release)
#   status                        show current / previous / available releases
#   prune                         delete old releases (keeps KEEP_RELEASES, never current or previous)
#
# Nothing here touches nginx, the database or the backend. A failed validation leaves the live site exactly as it was.
# Environment: WEB_ROOT (default /var/www/quickqare-web), KEEP_RELEASES (default 6), MIGRATE=1 (first run only, see below),
#              ASSET_KEEP_DAYS (default 14): how long content-hashed files of replaced releases stay available.

set -euo pipefail

ROOT="${WEB_ROOT:-/var/www/quickqare-web}"
KEEP="${KEEP_RELEASES:-6}"
ASSET_KEEP_DAYS="${ASSET_KEEP_DAYS:-14}"
REL="$ROOT/releases"
LIVE="$ROOT/dist"
LOCK="$ROOT/.deploy.lock"

die() { echo "web-release: ERROR: $*" >&2; exit 1; }
log() { echo "web-release: $*"; }

valid_id() { [[ "$1" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{5,79}$ ]] || die "invalid release id '$1'"; }

# Every deletion goes through here: the path must be non-empty and inside $REL or be the lock directory.
remove_dir() {
  local target="${1:?refusing to remove an empty path}"
  case "$target" in
    "$REL"/?*|"$LOCK") rm -rf -- "$target" ;;
    *) die "refusing to remove '$target' (outside $REL)" ;;
  esac
}

lock() {
  mkdir -p "$ROOT"
  if ! mkdir "$LOCK" 2>/dev/null; then
    local pid; pid="$(cat "$LOCK/pid" 2>/dev/null || true)"
    if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then die "another deployment is running (pid $pid)"; fi
    log "removing stale lock (pid ${pid:-unknown})"; remove_dir "$LOCK"; mkdir "$LOCK" || die "cannot take the deploy lock"
  fi
  echo $$ > "$LOCK/pid"
  trap 'remove_dir "$LOCK"' EXIT
}

current_id() { if [ -f "$ROOT/CURRENT" ]; then cat "$ROOT/CURRENT"; fi; }
previous_id() { if [ -f "$ROOT/PREVIOUS" ]; then cat "$ROOT/PREVIOUS"; fi; }
write_state() { printf '%s\n' "$2" > "$ROOT/$1.tmp" && mv -f "$ROOT/$1.tmp" "$ROOT/$1"; }

# A release must look like a complete build of the site, otherwise it is refused BEFORE anything is switched.
validate_release() {
  local dir="$1" id="$2" f
  [ -d "$dir" ] || die "release directory missing: $dir"
  for f in index.html 404.html app-shell.html robots.txt sitemap.xml .release.json; do [ -s "$dir/$f" ] || die "release is missing $f"; done
  if [ ! -d "$dir/assets" ] || [ -z "$(ls -A "$dir/assets" 2>/dev/null)" ]; then die "release has no assets/"; fi
  grep -q 'data-prerendered="true"' "$dir/index.html" || die "index.html is not the prerendered page"
  grep -q '<h1' "$dir/index.html" || die "index.html has no <h1>"
  grep -q 'rel="canonical" href="https://quickqare.in/"' "$dir/index.html" || die "index.html has no canonical for the apex origin"
  grep -q 'noindex' "$dir/404.html" || die "404.html must be noindex"
  grep -q 'noindex' "$dir/app-shell.html" || die "app-shell.html must be noindex"
  [ "$(head -c 5 "$dir/sitemap.xml")" = "<?xml" ] || die "sitemap.xml is not XML"
  local urls; urls="$(grep -o '<loc>' "$dir/sitemap.xml" | wc -l | tr -d ' ')"
  [ "$urls" -ge 5 ] || die "sitemap has only $urls URLs"
  grep -q '"id": *"'"$id"'"' "$dir/.release.json" || die ".release.json does not belong to release $id"
  # Nothing that could expose secrets or source.
  local bad; bad="$(find "$dir" \( -name '.env*' -o -name '*.pem' -o -name '*.key' -o -name '.git' -o -name 'node_modules' \) -print -quit)"
  [ -z "$bad" ] || die "release contains a forbidden file: $bad"
  # Every script/style the home page loads must exist (a half-copied upload would 404 in production).
  local ref
  for ref in $(grep -o '\(src\|href\)="/assets/[^"]*"' "$dir/index.html" | sed 's/^[a-z]*="//; s/"$//' | sort -u); do
    [ -s "$dir$ref" ] || die "index.html refers to $ref which is missing"
  done
}

# Tabs opened before a deploy still import the previous build's hashed chunks (cart, bookings, …) on their next
# navigation, so those files must outlive the switch. Copies every assets/ and img/ file of the outgoing release that the
# new one does not have, and remembers in .carried-assets when each was superseded so it is dropped after ASSET_KEEP_DAYS.
# Only ever ADDS files to the not-yet-live release; a problem here is reported and never blocks the deployment.
carry_assets() {
  local from="$1" to="$2" now max d path name since carried=0
  [ -d "$from" ] || return 0
  [[ "$ASSET_KEEP_DAYS" =~ ^[0-9]+$ ]] || { log "WARNING: ASSET_KEEP_DAYS is not a number; previous assets were not carried over"; return 0; }
  now="$(date +%s)"; max=$((ASSET_KEEP_DAYS * 86400))
  local -A superseded=()
  if [ -f "$from/.carried-assets" ]; then
    while read -r since name; do
      if [[ "$since" =~ ^[0-9]+$ ]] && [ -n "$name" ]; then superseded["$name"]="$since"; fi
    done < "$from/.carried-assets"
  fi
  # touch, not truncate: a rollback target already has records of its own.
  touch "$to/.carried-assets" || { log "WARNING: could not record carried assets"; return 0; }
  for d in assets img; do
    [ -d "$from/$d" ] || continue
    while IFS= read -r -d '' path; do
      name="${path#"$from"/}"
      [ -e "$to/$name" ] && continue
      since="${superseded["$name"]:-$now}"
      [ $((now - since)) -lt "$max" ] || continue
      if mkdir -p "$(dirname "$to/$name")" && cp -p "$path" "$to/$name"; then
        printf '%s %s\n' "$since" "$name" >> "$to/.carried-assets"; carried=$((carried + 1))
      else
        log "WARNING: could not carry over $name"
      fi
    done < <(find "$from/$d" -type f -print0)
  done
  log "kept $carried hashed file(s) from earlier releases available for open tabs"
}

switch_to() {
  local id="$1"
  if [ "${WEB_RELEASE_TEST_NO_SYMLINKS:-0}" = "1" ]; then
    # Test-only path for hosts without symlink support (a developer Windows PC). Production never sets this.
    rm -rf -- "${LIVE:?}"; cp -R "$REL/$id" "$LIVE"; return
  fi
  ln -sfn "$REL/$id" "$ROOT/dist.next"
  mv -Tf "$ROOT/dist.next" "$LIVE"   # rename(2): readers see the old or the new release, never a mixture
}

cmd_prepare() {
  valid_id "$1"; lock
  remove_dir "$REL/$1.incoming"; mkdir -p "$REL/$1.incoming"
  log "ready for upload: $REL/$1.incoming"
}

cmd_activate() {
  local id="$1"; valid_id "$id"; lock
  [ -d "$REL/$id.incoming" ] || die "nothing uploaded for $id (run prepare, then upload)"
  [ ! -e "$REL/$id" ] || die "release $id already exists"
  validate_release "$REL/$id.incoming" "$id"

  local prev legacy=0; prev="$(current_id)"
  if [ -e "$LIVE" ] && [ ! -L "$LIVE" ] && [ ! -f "$ROOT/CURRENT" ]; then
    # First run on a droplet that still serves a plain dist/ directory. Decide BEFORE anything is moved, so a refusal
    # leaves the upload and the live site exactly as they were.
    [ "${MIGRATE:-0}" = "1" ] || die "$LIVE is a plain directory (legacy layout). Re-run with MIGRATE=1 in a quiet moment (one rename, no data copied)."
    legacy=1
  fi
  if [ "$legacy" = 1 ]; then carry_assets "$LIVE" "$REL/$id.incoming"
  elif [ -n "$prev" ]; then carry_assets "$REL/$prev" "$REL/$id.incoming"
  fi
  mv "$REL/$id.incoming" "$REL/$id"
  if [ "$legacy" = 1 ]; then
    # Keep the old plain directory as a release, then link (one rename each; the gap between them is milliseconds).
    prev="legacy-$(date +%Y%m%d%H%M%S)"
    if [ "${WEB_RELEASE_TEST_NO_SYMLINKS:-0}" != "1" ]; then
      # Prove a symlink can be created BEFORE the live directory is moved away.
      ln -sfn "$REL/$id" "$ROOT/dist.next" || { mv "$REL/$id" "$REL/$id.incoming"; die "cannot create the release symlink; nothing was changed"; }
    fi
    mv "$LIVE" "$REL/$prev"
    log "legacy dist/ kept as release $prev"
    if ! switch_to "$id"; then
      mv "$REL/$prev" "$LIVE" && mv "$REL/$id" "$REL/$id.incoming"
      die "switch failed; the legacy dist/ was restored and the upload kept"
    fi
  else
    switch_to "$id"
  fi
  write_state CURRENT "$id"
  if [ -n "$prev" ]; then write_state PREVIOUS "$prev"; fi
  log "ACTIVE: $id (previous: ${prev:-none})"
  prune_locked
}

cmd_rollback() {
  lock
  local target="${1:-$(previous_id)}"; [ -n "$target" ] || die "no previous release recorded"
  valid_id "$target"; [ -d "$REL/$target" ] || die "release $target does not exist"
  local cur; cur="$(current_id)"
  [ "$cur" != "$target" ] || die "release $target is already active"
  # Same reason as on activate, in the other direction: tabs opened on the release being rolled back keep working.
  if [ -n "$cur" ]; then carry_assets "$REL/$cur" "$REL/$target"; fi
  switch_to "$target"
  write_state CURRENT "$target"
  if [ -n "$cur" ]; then write_state PREVIOUS "$cur"; fi
  log "ROLLED BACK: now serving $target (was ${cur:-unknown})"
}

cmd_status() {
  echo "root:     $ROOT"
  echo "current:  $(current_id)"
  echo "previous: $(previous_id)"
  echo "releases:"
  ls -1t "$REL" 2>/dev/null | sed 's/^/  /' || true
}

prune_locked() {
  local keep_cur keep_prev n=0 d
  keep_cur="$(current_id)"; keep_prev="$(previous_id)"
  # Abandoned uploads (older than two hours), then releases beyond KEEP.
  for d in $(find "$REL" -maxdepth 1 -name '*.incoming' -mmin +120 2>/dev/null || true); do remove_dir "$d"; done
  for d in $(ls -1t "$REL" 2>/dev/null | grep -v '\.incoming$' || true); do
    n=$((n + 1))
    if [ "$n" -le "$KEEP" ]; then continue; fi
    if [ "$d" = "$keep_cur" ] || [ "$d" = "$keep_prev" ]; then continue; fi
    remove_dir "$REL/$d"; log "pruned $d"
  done
}
cmd_prune() { lock; prune_locked; }

case "${1:-}" in
  prepare)  [ $# -eq 2 ] || die "usage: prepare <id>";  cmd_prepare "$2" ;;
  activate) [ $# -eq 2 ] || die "usage: activate <id>"; cmd_activate "$2" ;;
  rollback) cmd_rollback "${2:-}" ;;
  status)   cmd_status ;;
  prune)    cmd_prune ;;
  *) die "usage: $0 {prepare <id>|activate <id>|rollback [id]|status|prune}" ;;
esac
