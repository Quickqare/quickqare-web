#!/usr/bin/env bash
# Post-deployment health check against the LIVE site (or any base URL).
#   deploy/web-healthcheck.sh https://quickqare.in
# Exit 0 only if every check passes. Used by the workflow after the release switch; a failure triggers rollback.
set -uo pipefail
BASE="${1:-https://quickqare.in}"; BASE="${BASE%/}"
fail=0
ok()  { echo "  ok   $*"; }
bad() { echo "  FAIL $*" >&2; fail=1; }
# get <path> <outfile>  → prints the HTTP status; headers are saved next to the body as <outfile>.h
get() { curl -sS -m 20 -o "$2" -D "$2.h" -w '%{http_code}' "$BASE$1" 2>/dev/null || echo 000; }
hdr() { grep -i "^$2:" "$1.h" | head -1 | tr -d '\r' | cut -d' ' -f2-; }

tmp="$(mktemp -d)"
trap 'rm -rf -- "${tmp:?}"' EXIT

c=$(get / "$tmp/home"); if [ "$c" = 200 ]; then ok "/ → 200"; else bad "/ → $c"; fi
if grep -q 'data-prerendered="true"' "$tmp/home"; then ok "/ is the prerendered page"; else bad "/ is not prerendered"; fi
if grep -q 'rel="canonical" href="https://quickqare.in/"' "$tmp/home"; then ok "/ canonical"; else bad "/ canonical missing"; fi
if [ "$(grep -o '<h1' "$tmp/home" | wc -l | tr -d ' ')" = 1 ]; then ok "/ has one <h1>"; else bad "/ <h1> count"; fi

for p in /terms /privacy-policy /refund-policy /contact-us /category/ac; do
  c=$(get "$p" "$tmp/p"); if [ "$c" = 200 ]; then ok "$p → 200"; else bad "$p → $c"; fi
done

c=$(get /sitemap.xml "$tmp/sm")
if [ "$c" = 200 ] && head -c 5 "$tmp/sm" | grep -q '<?xml'; then ok "sitemap.xml is XML ($(grep -c '<loc>' "$tmp/sm") URLs)"; else bad "sitemap.xml → $c"; fi
c=$(get /robots.txt "$tmp/rb")
if [ "$c" = 200 ] && grep -qi '^user-agent' "$tmp/rb"; then ok "robots.txt"; else bad "robots.txt → $c"; fi

c=$(get /this-page-does-not-exist "$tmp/nf"); if [ "$c" = 404 ]; then ok "unknown URL → 404"; else bad "unknown URL → $c (soft 404?)"; fi
c=$(get /cart "$tmp/cart")
if [ "$c" = 200 ] && hdr "$tmp/cart" x-robots-tag | grep -qi noindex; then ok "/cart → 200 + X-Robots-Tag noindex"; else bad "/cart → $c or missing X-Robots-Tag"; fi

asset="$(grep -o '/assets/[^"]*\.js' "$tmp/home" | head -1)"
if [ -n "$asset" ]; then
  c=$(get "$asset" "$tmp/js"); if [ "$c" = 200 ]; then ok "$asset → 200"; else bad "$asset → $c"; fi
  if hdr "$tmp/js" cache-control | grep -qi immutable; then ok "hashed asset is immutable"; else bad "hashed asset not immutable"; fi
else
  bad "no script asset found on /"
fi

if [ "$fail" -ne 0 ]; then echo "HEALTH CHECK FAILED" >&2; exit 1; fi
echo "health check passed"
