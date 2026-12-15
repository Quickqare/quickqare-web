# First supervised release — checklist (prepared 15 Dec 2026, NOT executed)

Release candidate: `20261215-183837-manual1` — strict build against the live API passed (12 pages, 11 sitemap URLs,
598 SEO checks, 9.7 MB archive, 387 files). Built from commit `2653126` **plus uncommitted changes**, with
`VITE_API_BASE_URL=https://api.quickqare.in`. Everything for the droplet is in one folder on the PC
(`…\scratchpad\release-kit`, see the PC step below).

Design: release first, nginx second, in ONE sitting. The old site is kept automatically as release `legacy-<time>`.
Rollback = nginx first, then release. Expected live-risk window: about one minute.

## 0. Decisions and approvals — all must be "yes" before you start
- [x] **Register-as-Professional form:** RESOLVED. An earlier note said `/api/partner-leads` was missing; that was a wrong inference (the route is POST-only, so a GET 404s even when it exists). A POST with an empty phone returned our own validation error (HTTP 400), so the live backend has it. No backend update is needed for this release.
- [ ] **Window:** quiet time chosen; you are at the keyboard for the whole thing; nobody else is deploying.
- [ ] **You say "go"** for steps 4–5 (the only steps that change what visitors see).
- [ ] Server `.env` variable NAMES reviewed (see 1.1) — the new build must not need anything the old one had.

## 1. Before the window (no visitor impact)
1.1 / 1.2 DONE 15 Dec 2026: server `.env` has only `VITE_API_BASE_URL` and `VITE_API_TARGET` (dev-only); `sites-enabled/quickqare-web` is a symlink to `sites-available/quickqare-web` (the commands below write through it and keep the link); certbot authenticator = `nginx` for both certificates.
1.3 On the PC (PowerShell): copy the kit
    `scp -r "C:\Users\sk296\AppData\Local\Temp\claude\s\547160543954\scratchpad\release-kit" root@YOUR_SERVER_IP:/root/qq-kit`
1.4 On the droplet: verify, then back up
    ```
    cd /root/qq-kit && sha256sum *      # must equal the list in section 6
    mkdir -p /var/backups/nginx && tar czf /var/backups/nginx/nginx-$(date +%Y%m%d-%H%M).tar.gz -C / etc/nginx
    cp -L /etc/nginx/sites-enabled/quickqare-web /root/quickqare-web.live.bak
    cp -a /var/www/quickqare-web/dist /root/dist-legacy-copy      # belt and braces (544 KB)
    ```
1.5 Stage the release (still invisible to visitors):
    ```
    W=/var/www/quickqare-web; ID=20261215-183837-manual1
    mkdir -p $W/bin && cp /root/qq-kit/web-release.sh /root/qq-kit/web-healthcheck.sh $W/bin/ && chmod 755 $W/bin/*.sh
    $W/bin/web-release.sh prepare $ID
    tar xzf /root/qq-kit/$ID.tar.gz --no-same-owner -C $W/releases/$ID.incoming
    chmod -R u=rwX,go=rX $W/releases/$ID.incoming
    cp /root/qq-kit/qq-redirects.map /root/qq-kit/qq-gone.map /etc/nginx/snippets/
    ls $W/releases/$ID.incoming | head -30; cat $W/releases/$ID.incoming/.release.json
    ```
    Checkpoint: `nginx -t` still says OK (nothing loaded the new maps yet); `curl -sI https://quickqare.in | head -1` still 200.

## 2. Open a second terminal on the droplet for watching (optional but recommended)
`tail -f /var/log/nginx/error.log`

## 3. Last look — stop here if anything is odd
Memory/disk fine (`free -m; df -h /`), `docker ps` shows the backend up, `curl -s https://api.quickqare.in/api/app-config | head -c 80` OK.

## 4. THE SWITCH (needs your "go"). Paste as one block
```
W=/var/www/quickqare-web; ID=20261215-183837-manual1
if MIGRATE=1 WEB_ROOT=$W $W/bin/web-release.sh activate $ID; then
  echo ">> release switched"
  cat /root/qq-kit/quickqare-web.new > /etc/nginx/sites-enabled/quickqare-web
  if nginx -t; then systemctl reload nginx && echo ">> nginx reloaded"; else cat /root/quickqare-web.live.bak > /etc/nginx/sites-enabled/quickqare-web; echo ">> NGINX TEST FAILED: old file restored, nothing reloaded. Run rollback R2 now."; fi
else
  echo ">> ACTIVATE FAILED: site unchanged. Do NOT continue."
fi
```
(If `ln`, disk or lock problems occur, the script refuses before touching the live site — that was tested.)

## 5. Verify (2 minutes)
```
bash /var/www/quickqare-web/bin/web-healthcheck.sh https://quickqare.in      # must end "health check passed"
curl -sI https://www.quickqare.in/terms | head -3                              # 301 → https://quickqare.in/terms
curl -sI https://quickqare.in/nope | head -1                                   # 404
curl -sI https://api.quickqare.in/api/app-config | head -1                     # 200 (API untouched)
```
In a browser (use a private window): home, a category page, open Login (OTP box appears), open the cart, then DevTools →
Network: API calls go to `api.quickqare.in` and succeed. Do NOT pay. Check one policy page and the footer links.
Failure on any item → section 7.

## 6. Expected checksums (kit)
```
1d453c466ddb6351703667281235734b9cd4e5e6a7638aae2a353a62e30d733d  20261215-183837-manual1.tar.gz
fc0d22c2fae2ab3af43462ffb92646f20b0d061ed53d487f4378f304b73004a6  qq-gone.map
fc0d22c2fae2ab3af43462ffb92646f20b0d061ed53d487f4378f304b73004a6  qq-redirects.map
b24db268660ee76eb3f55edc90d59696a3ff113a20036993d00eab726e95ca72  quickqare-web.new
4ed90851c71f65b861ffebdf41bab5596e5a8331478aca09d505e706ea268e92  web-healthcheck.sh
a811f1b7c237a8c18bfa4de7645e5dfc44b0114351e3a51eb1ab6d9fcbf69e11  web-release.sh
```
(If you re-run the build, the tarball hash changes — I will regenerate this list.)

## 7. ROLLBACK — nginx FIRST, then the release (the new nginx 404s the old single-page site)
```
R1: cat /root/quickqare-web.live.bak > /etc/nginx/sites-enabled/quickqare-web && nginx -t && systemctl reload nginx
R2: WEB_ROOT=/var/www/quickqare-web /var/www/quickqare-web/bin/web-release.sh rollback     # back to legacy-<time>
R3: curl -sI https://quickqare.in | head -1 ; curl -s -o /dev/null -w '%{http_code}\n' https://quickqare.in/terms   # old site: 200 on both
```
If even that misbehaves: `rm -rf` is NOT needed — `/root/dist-legacy-copy` is a byte copy of the old `dist`.

## 8. After success (same day)
- [ ] `certbot renew --dry-run` (if authenticator is `nginx`, it reloads nginx once; do it now while you are watching).
- [ ] **Stop running `npm run build` / `git pull` in /var/www/quickqare-web.** `dist` is now a link; a build there would
      overwrite the live release. Releases come from this process (or the workflow, later).
- [ ] Tell me the result; I commit the web changes (needs your OK) so the repo matches what is live.
- [ ] Submit the new sitemap in Search Console (separate step; GTM publish, analytics and ads stay OFF).

## 9. Not part of this window (later, each needs its own approval)
GitHub workflow secrets + `WEB_DEPLOY_ENABLED` + required reviewers; pinned actions; backend notifier; `client_max_body_size 20M`
on the API; http2; WebSocket upgrade headers.
