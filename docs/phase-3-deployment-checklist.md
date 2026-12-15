# Phase 3 — deployment checklist (nothing here has been applied)

> **Superseded in part by `phase-4-production-readiness.md`**: the nginx file is now `deploy/nginx/quickqare.conf.candidate` (validated with a real nginx 1.30.7), deployment is versioned/atomic through `deploy/web-release.sh` and the GitHub workflow, and the build report is `reports/seo-report.json` (no longer inside `dist/`). The Search Console / Bing / verification tables below remain valid.

Nothing below was done by the implementation: no commit, push, deploy, production nginx change, DNS change, GTM publish or Clarity activation. Order matters.

## 0. Before you deploy — decisions only the owner can make

1. **Rebuild cadence.** Static pages only change on rebuild. Pick one: rebuild on every web deploy (minimum), plus a nightly cron rebuild, plus a rebuild after catalog/policy edits. The build needs network access to `https://api.quickqare.in` (it takes a snapshot); if the API is down it falls back to a < 24 h snapshot or emits the affected pages as `noindex` — it never publishes placeholders. Use `SEO_STRICT=1 npm run build` in CI to fail instead.
2. **Marketing claims in the static HTML** (not added by this work, but now crawlable): "Verified pros. 2-hour response.", "Background-checked experts", "★ 4.8 Rated". Substantiate or remove (audit QQ-020) before adding any rich-result markup.
3. **Privacy policy / cookie banner** wording from Phase 2D is still awaiting your approval.
4. Confirm the **apex (`quickqare.in`) is the preferred host** (the plan and all canonicals assume it) and that the TLS certificate covers `www.quickqare.in` (needed for the www → apex redirect).

## 1. Deploy order

1. **Build** on the droplet or CI: `npm ci && npm run build` (runs images → tsc → client → SSR → prerender). Read the log: `[prerender] wrote 12 pages …`, `problems: []` in `reports/seo-report.json`. If it prints `emitted as noindex`, stop and find out why before publishing.
2. **Verify the build** before it goes live: `npm run verify:seo` (must print `… checks passed`).
3. **Install the nginx snippet and server blocks** from `deploy/nginx/quickqare.conf.candidate` (keep your current CSP line; analytics CSP additions stay as described in `nginx-csp-change.md`):
   * `sudo nginx -t` — **mandatory; this file was never run through nginx**.
   * Keep the old config as `…conf.bak`; `sudo systemctl reload nginx`.
4. **Copy `dist/` to `/var/www/quickqare-web/dist`** (rsync into a new directory then switch a symlink, so a half-copied site is never served and rollback is one command).
   * Do steps 3 and 4 together: the new nginx rules assume the new file layout (`terms.html`, `category/*.html`, `404.html`, `app-shell.html`). Old config + new files still works for `/`, but private routes and unknown URLs would then be served by the old SPA fallback (200 + home page).
5. **Do not enable analytics** in this deploy (`VITE_ANALYTICS_ENABLED` stays unset). The analytics build/GTM publish is a separate approval (Phase 2D checklist).
6. **api.quickqare.in** (separate server block, optional but the biggest remaining network win): enable gzip for `application/json`. `/api/services` is 256 KB uncompressed today (14.7 KB gzipped).

## 2. Verify production immediately after deploy (5 minutes)

Run the same verifier against the live site: `node scripts/verify-seo.mjs --dir dist --base https://quickqare.in` — all checks should pass (it also needs the local `dist/` for the file comparisons). By hand:

| Check | Expected |
|---|---|
| `curl -sI http://quickqare.in/terms?utm_source=x` | `301` → `https://quickqare.in/terms?utm_source=x` (one hop) |
| `curl -sI https://www.quickqare.in/terms` | `301` → `https://quickqare.in/terms` |
| `curl -sI https://quickqare.in/terms/` | `301` → `/terms` |
| `curl -sI https://quickqare.in/robots.txt` / `/sitemap.xml` | `200`, `text/plain` / `application/xml`, **not HTML** |
| `curl -s https://quickqare.in/sitemap.xml` | 11 URLs, all `https://quickqare.in/…` |
| `curl -sI https://quickqare.in/nope` and `/category/nope` | **`404`**, `X-Robots-Tag: noindex` |
| `curl -sI https://quickqare.in/cart` (and `/bookings/abc`) | `200`, `X-Robots-Tag: noindex, nofollow` |
| `curl -sI https://quickqare.in/api/services` | `404` JSON |
| `curl -sI https://quickqare.in/assets/<hash>.js` | `Cache-Control: public, max-age=31536000, immutable`, `Content-Encoding: gzip` |
| `curl -s https://quickqare.in/terms \| grep -c "<h1"` | `1`, and the policy text is in the HTML |
| Browser, JS disabled: `/`, `/category/ac`, `/terms` | content visible, links work |
| Browser: log in, cart, a booking up to the payment sheet (do not pay) | works; Razorpay loads only at Pay |
| Chrome DevTools console on `/`, `/terms`, `/category/ac` | no hydration errors |
| Cookie banner / analytics | unchanged (still off unless the analytics build is deployed) |

## 3. Google Search Console (owner action; needs a verified property)

1. Add/verify **`https://quickqare.in/`** as a URL-prefix property (and a **Domain** property if you can add a DNS TXT record — it also covers `www` and http).
2. **Sitemaps** → submit `https://quickqare.in/sitemap.xml`. Expect "Success, 11 URLs discovered".
3. **URL Inspection** on `/`, `/category/ac`, `/beauty-for-women`, `/terms`: "Test live URL" → the **rendered HTML** shows the headings and links; canonical = itself; "Indexing allowed". Then "Request indexing" for these four.
4. Inspect `/referral` (it was indexed): after the next crawl it should report "Excluded by 'noindex' tag"; if it lingers, use **Removals → Temporary removal** for `/referral` and `https://www.quickqare.in/*`.
5. **Settings → Crawl stats** and **Pages**: watch for "Soft 404" (should drop to 0), "Duplicate without user-selected canonical" for `www` URLs (should clear after the redirect).
6. **Core Web Vitals** report: no data until enough real visits; do not expect it for weeks.
7. If the old www host is verified separately, set nothing there — just let the 301 do the work. Do **not** use the Change-of-Address tool (same domain).

## 4. Bing Webmaster Tools (owner action)

1. Sign in with a Microsoft/Google account, **Add site** `https://quickqare.in/` (import from Search Console if available) and verify (DNS CNAME or meta tag).
2. **Sitemaps** → submit `https://quickqare.in/sitemap.xml`.
3. **URL Inspection** on `/` and `/category/ac`; **Submit URLs** for the four key pages.
4. **IndexNow** is optional (no key file is deployed; `.well-known` is reserved for it — add the key file there if you adopt it).
5. Bing showed a human-verification challenge during the earlier audit; verify the site is reachable from Bing's crawler (Webmaster Tools → Crawl Control).

## 5. Rollback

* **Fastest (seconds):** switch the `dist` symlink back to the previous directory and `sudo systemctl reload nginx` with the previous config (`…conf.bak`). The old SPA works unchanged.
* **Code:** `git checkout pre-phase-3 -- .` (or `git revert` the Phase 3 commit). Tag `pre-phase-3` = the Phase 2D commit `472a053` as pushed. `npm run build:client` produces the old-style client-only bundle (no prerender) from the current code if you only want to disable prerendering.
* After a rollback: remove the sitemap in Search Console if the old site is live again (the old site has no sitemap, so crawlers would see an HTML page there).
* Nothing is stored server-side by this feature; no database or backend change exists to undo.

## 6. Ongoing

* Re-run `npm run verify:seo` in CI after every build. `reports/seo-report.json` lists every page, whether it is indexable, and any problem.
* Re-measure Lighthouse/PageSpeed after deploy; compare with `phase-3c-performance.md`.
* Next SEO phases (not started): service-level pages, Kolkata location pages (need verified coverage data), Google Business Profile, reviews (real ones only), `Service`/`LocalBusiness` structured data.
