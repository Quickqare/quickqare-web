# Live-merged nginx candidate (NOT APPLIED)

Built 15 Dec 2026 from the real files on the droplet. Only `/etc/nginx/sites-enabled/quickqare-web` changes.
`quickqare-api` stays exactly as it is (`quickqare-api.live` here is only the test copy).

Verified: `node deploy/nginx/test/run-merge-tests.mjs --nginx <nginx 1.30.7>` → 29/29 (nginx -t clean, no warnings).

## Facts about production that shaped this
- Live web = `git pull && npm run build` as root in /var/www/quickqare-web; `dist/` is a real directory (544 KB).
- API vhost: no Upgrade/Connection headers (Socket.IO currently runs without a WebSocket upgrade), no client_max_body_size
  (1 MB default), no maintenance page, no http2. NONE of that is changed here.
- Headers snippet on the droplet is `snippets/quickqare-security-headers.conf`; its CSP is identical to the repo copy.

## Order matters (new nginx 404s the old single-page build; old nginx + new build gives hydration flicker)
Do it in one supervised window, release first, nginx second, rollback in the reverse order.

1. Local: build strict; the workflow's build job (or `npm run build:ci`) produces `dist/` + `.release.json`.
2. Droplet (read-only first): `bash rehearse-release.sh /path/to/web-release.sh` (touches only /tmp).
3. Upload + validate: `web-release.sh prepare ID` → rsync dist/ to releases/ID.incoming/ (no switch yet).
4. Nginx prep (no reload yet), on the droplet:
   ```
   bash nginx-backup.sh                                        # backs up /etc/nginx
   cp /etc/nginx/sites-enabled/quickqare-web /root/quickqare-web.live.bak
   cp quickqare-web /root/quickqare-web.new                    # outside sites-enabled, so nothing loads it yet
   cp ../snippets/qq-redirects.map ../snippets/qq-gone.map /etc/nginx/snippets/
   ```
5. Switch: `MIGRATE=1 WEB_ROOT=/var/www/quickqare-web ./bin/web-release.sh activate ID` and IMMEDIATELY
   `cp /root/quickqare-web.new /etc/nginx/sites-enabled/quickqare-web && nginx -t && systemctl reload nginx`.
6. `bash deploy/web-healthcheck.sh https://quickqare.in`.
7. Rollback (nginx first!): `cp /root/quickqare-web.live.bak /etc/nginx/sites-enabled/quickqare-web && nginx -t && systemctl reload nginx`,
   then `web-release.sh rollback` (goes back to the legacy-<time> release).
8. After first success: stop running `npm run build` in /var/www/quickqare-web (it would write through the symlink).
9. Certbot: `certbot renew --dry-run` (the nginx authenticator reloads nginx — do it in the same window).

## Optional, separate decisions (not in this file)
- `client_max_body_size 20M;` on the API vhost (admin photo uploads currently 413 above 1 MB).
- `http2 on;` on both 443 servers (currently HTTP/1.1).
- WebSocket upgrade headers on the API (changes live realtime behaviour; test with the apps first).
- Maintenance page: needs /var/www/quickqare-maintenance created first.
