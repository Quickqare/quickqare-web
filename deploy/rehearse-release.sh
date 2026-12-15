#!/usr/bin/env bash
# Rehearses the whole release lifecycle in a THROWAWAY directory. Touches nothing else: no nginx, no /var/www, no network.
#   bash rehearse-release.sh /path/to/web-release.sh        (run on the droplet or any Linux box)
# Refuses to run unless its working root is under /tmp or $TMPDIR.
set -uo pipefail
SCRIPT="$(readlink -f "${1:?usage: rehearse-release.sh /path/to/web-release.sh}")"
[ -f "$SCRIPT" ] || { echo "no such script"; exit 2; }
BASE="$(mktemp -d "${TMPDIR:-/tmp}/qq-rehearsal.XXXXXX")"
case "$BASE" in /tmp/qq-rehearsal.*|"${TMPDIR:-/nonexistent}"/qq-rehearsal.*) ;; *) echo "refusing: $BASE is not a temp dir"; exit 2;; esac
export WEB_ROOT="$BASE/site" KEEP_RELEASES=3
pass=0; failn=0
t() { local n="$1"; shift; if "$@"; then echo "  PASS $n"; pass=$((pass+1)); else echo "  FAIL $n"; failn=$((failn+1)); fi; }
mk() { # mk <dir> <id> [broken]  — a release that satisfies validate_release
  local d="$1" id="$2"; mkdir -p "$d/assets"
  echo 'console.log(1)' > "$d/assets/app-$id.js"
  printf '<!doctype html><html><head><link rel="canonical" href="https://quickqare.in/"></head><body data-prerendered="true"><h1>Home %s</h1><script src="/assets/app-%s.js"></script></body></html>' "$id" "$id" > "$d/index.html"
  echo '<html><meta name="robots" content="noindex">nf</html>' > "$d/404.html"
  echo '<html><meta name="robots" content="noindex">shell</html>' > "$d/app-shell.html"
  echo 'User-agent: *' > "$d/robots.txt"
  { echo '<?xml version="1.0"?><urlset>'; for i in 1 2 3 4 5 6; do echo "<url><loc>https://quickqare.in/p$i</loc></url>"; done; echo '</urlset>'; } > "$d/sitemap.xml"
  printf '{"id": "%s"}' "$id" > "$d/.release.json"
  [ "${3:-}" = broken ] && rm "$d/sitemap.xml"
  return 0
}
live_id() { grep -o 'Home [^<]*' "$WEB_ROOT/dist/index.html" | head -1; }
up() { local id="$1" kind="${2:-}"; bash "$SCRIPT" prepare "$id" >/dev/null && mk "$WEB_ROOT/releases/$id.incoming" "$id" "$kind"; }

echo "rehearsal root: $BASE   ($(uname -sr), bash $BASH_VERSION)"
mkdir -p "$WEB_ROOT/dist"; echo '<html>LEGACY SPA</html>' > "$WEB_ROOT/dist/index.html"   # simulated legacy plain dist/
r1=20261215-100000-aaaaaaa; r2=20261215-110000-bbbbbbb; r3=20261215-120000-ccccccc; r4=20261215-130000-ddddddd

echo "1 legacy → first release"
up $r1
t "refuses legacy layout without MIGRATE"       bash -c "! bash '$SCRIPT' activate $r1 >/dev/null 2>&1"
t "…and left the legacy site untouched"          grep -q LEGACY "$WEB_ROOT/dist/index.html"
t "activates with MIGRATE=1"                     env MIGRATE=1 bash "$SCRIPT" activate $r1 >/dev/null
t "dist is now a symlink to the release"         test "$(readlink "$WEB_ROOT/dist")" = "$WEB_ROOT/releases/$r1"
t "legacy kept as a release (rollback target)"   bash -c "ls '$WEB_ROOT/releases' | grep -q '^legacy-'"
t "serves release 1"                             test "$(live_id)" = "Home $r1"

echo "2 failed deployment keeps the live site"
up $r2 broken
t "invalid upload is refused"                    bash -c "! bash '$SCRIPT' activate $r2 >/dev/null 2>&1"
t "live still release 1"                         test "$(live_id)" = "Home $r1"
t "CURRENT unchanged"                            test "$(cat "$WEB_ROOT/CURRENT")" = "$r1"

echo "3 next good release, concurrency lock"
up $r3
mkdir "$WEB_ROOT/.deploy.lock"; echo $$ > "$WEB_ROOT/.deploy.lock/pid"
t "second deployment blocked while lock held"    bash -c "! bash '$SCRIPT' activate $r3 >/dev/null 2>&1"
rm -rf "$WEB_ROOT/.deploy.lock"
t "activates release 3"                          bash "$SCRIPT" activate $r3 >/dev/null
t "PREVIOUS is release 1"                        test "$(cat "$WEB_ROOT/PREVIOUS")" = "$r1"

echo "4 atomic switch under read load"
up $r4
( bad=0; for i in $(seq 1 400); do c="$(cat "$WEB_ROOT/dist/index.html" 2>/dev/null | grep -c '<h1>')"; [ "$c" = 1 ] || bad=1; done; echo $bad > "$BASE/readerbad" ) &
rp=$!
bash "$SCRIPT" activate $r4 >/dev/null; bash "$SCRIPT" rollback >/dev/null; bash "$SCRIPT" rollback >/dev/null
wait $rp
t "no reader ever saw a missing/partial page"    test "$(cat "$BASE/readerbad")" = 0

echo "5 manual rollback + prune"
bash "$SCRIPT" rollback "$r3" >/dev/null 2>&1; true
t "rollback to a named release"                  bash -c "bash '$SCRIPT' rollback $r1 >/dev/null && test \"\$(grep -o 'Home [^<]*' '$WEB_ROOT/dist/index.html' | head -1)\" = 'Home $r1'"
t "rollback to a missing release is refused"     bash -c "! bash '$SCRIPT' rollback 20200101-000000-zzzzzzz >/dev/null 2>&1"
bash "$SCRIPT" prune >/dev/null
t "current + previous survive pruning"           bash -c "test -d '$WEB_ROOT/releases/$(cat "$WEB_ROOT/CURRENT")' && test -d '$WEB_ROOT/releases/$(cat "$WEB_ROOT/PREVIOUS")'"
t "nothing was written outside $BASE"            test -z "$(find /var/www -newer "$BASE/readerbad" -maxdepth 2 2>/dev/null | head -1)"

echo; echo "passed $pass, failed $failn"; rm -rf -- "${BASE:?}"
[ "$failn" = 0 ]
