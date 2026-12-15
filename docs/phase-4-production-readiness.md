# Phase 4 — production readiness

Status: implemented and verified locally; **nothing committed, pushed, deployed, published or activated**. No production nginx change, no DNS change, no GTM publish, Clarity still paused, analytics still off by default, advertising consent still denied. The automated workflow is **inert** until the repository variable `WEB_DEPLOY_ENABLED=true` is set.

Repositories touched: `web/` (everything below) and `quickqare-backend/` (one new service + one line in the admin router, off by default).

## 1. Automated rebuilds

### What I found (existing architecture)
* **Backend**: GitHub Actions (`quickqare-backend/.github/workflows/deploy-digitalocean.yml`) → SSH to the droplet → `docker compose up -d --build`, serialised by a concurrency group, health-gated. Secrets named `DO_HOST`, `DO_USER`, `DO_SSH_KEY`, `DO_APP_DIR`.
* **Web**: **no workflow exists in the web repo** and the repo does not say how `dist/` reaches `/var/www/quickqare-web/dist` (docs only say that is where nginx serves it). The live response headers show a static nginx (`nginx/1.30.7`) with no compression and no cache headers on assets, i.e. different from the reference file in the backend repo.
* **Admin** panel deploys through its own mechanism (Netlify-style `netlify.toml`); out of scope.

### Design chosen: GitHub Actions + SSH release directories (not a build server on the droplet)
```
admin edits public content ─▶ backend (admin router middleware, allow-list, debounce 5 min / max-wait 30 min / min-gap 10 min)
                              └─▶ GitHub workflow_dispatch  (fine-grained token, Actions:write on the web repo only)
every 6 h (cron) ───────────────────────────────────────────▶ same workflow
push to main ───────────────────────────────────────────────▶ same workflow
workflow "rebuild-site.yml":  concurrency group (1 run, 1 waiting)
   build job   npm ci → tsc → 355 tests → build:ci (STRICT) → verify:seo → serve + HTTP/hydration/a11y checks → manifest → "changed?"
   deploy job  (environment: production, optional approval) rsync to releases/<id>.incoming → web-release.sh activate (validates, atomic switch)
               → health check against https://quickqare.in → automatic rollback on failure
```
Why this fits: reuses the existing GitHub + SSH + secrets pattern; no inbound webhook port or build tooling on the droplet (smaller attack surface); the runner has Node 24 like the backend image; GitHub's concurrency group gives "one at a time, bursts coalesce" for free.

### Requirement → mechanism
| Requirement | How |
|---|---|
| Event-driven on services/categories/policies/SEO content | `quickqare-backend/services/webRebuild.service.js` + `publicContentWatcher` in `admin/routes/v1/index.js`. **Allow-list**: successful admin writes to `/services/**`, `/catalog/**`, `/policies/:type`, and `PATCH /settings` only when the body contains `contactInfo`, `socialLinks`, `homeTheme`, `defaultBannerEnabled`, `homeIconAnimation(Enabled)`. |
| **No** rebuild for bookings, payments, customers, partner availability | Not in the allow-list; 20 negative test cases (bookings, refunds, partners/availability, credits, coupons, zones, banners, offers, emergency flags, non-public settings, learning, auth, GETs, failed writes). Cron jobs that update learned durations never go through the admin router. |
| Scheduled fallback every six hours | `cron: "17 */6 * * *"`. |
| Authenticated triggers | GitHub's API with a fine-grained token (backend) / GitHub login (manual). The workflow has no public endpoint. |
| Debouncing | trailing 5 min quiet period, 30 min max wait, 10 min minimum gap (env-tunable); the workflow keeps at most one waiting run. |
| Concurrent-build protection | workflow `concurrency: web-release` (never cancels a running deploy) **and** the server-side deploy lock in `web-release.sh`. |
| Atomic deployment | `releases/<id>/` + `ln -sfn` + `mv -T` (rename(2)); nginx root stays `/var/www/quickqare-web/dist`, which becomes the symlink. |
| Keep last good deployment on failure | strict build aborts before upload; `activate` validates before switching; health check failure → rollback; the previous 6 releases are kept. |
| Never replace healthy pages with incomplete/noindex ones | strict mode never falls back to a cached snapshot and exits non-zero on **any** degraded page; the snapshot validator + shrink guard (below) reject partial API answers. Verified by experiment: unreachable API → exit 1, nothing written; fake previous release of 1000 services → exit 1 "catalog shrank … >50%", live files byte-identical afterwards. |
| Build validation before deployment | tsc, 355 tests, strict prerender, `verify-seo` (668 checks), HTTP/hydration (55)/a11y (252) checks in real Chrome, release validation on the server. |
| Identical content not redeployed | `contentHash` in `.release.json` compared with the live one (scheduled runs normally do nothing). |

### Failure behaviour of the notifier
In-memory debounce: if the backend restarts inside a debounce window the event is lost; the six-hourly schedule is the backstop (the worst case is a ≤ 6 h delay, never a wrong site). GitHub errors are logged, retried after 2 min, and never reach the admin who saved the change. The token is never logged.

## 2. Marketing-claim corrections
Applied exactly as specified, then extended to every similar claim found (public copy, metadata, JSON-LD):

| Where | Before | After |
|---|---|---|
| Home trust pills | "★ 4.8 Rated" | "Quality-focused home services" |
| | "⚡ 2hr Response" | "Convenient service scheduling" |
| | "✓ Verified Pros" | "Professional service providers" |
| Home default banner | "Verified pros. 2-hour response." / "Background-checked experts…" | "Professional service providers." / "Secure online payments and upfront pricing on every booking." |
| Home | "booked in minutes, at your door in hours"; "Organic cones…"; "A verified professional arrives" | "booked online and done at your door"; "Intricate designs…"; "A professional service provider arrives" |
| Footer, Beauty page | "Trusted home services…celebrations"; "trusted professionals"; "Book in minutes" | neutral wording (celebrations were discontinued) |
| Category page templates (`serviceDetails.ts`) | "Up to 30 days warranty", "Service guarantee with post-job support", "verified experts/partners/electricians", "Certified electricians", "Preferred by customers…", "hygienic", "organic cone", "in 60 mins" | neutral, factual wording |

**"Verified pros" decision — removed.** The backend has partner approval (`approvalStatus: APPROVED` is required for assignment) but verification is an **admin toggle** (`partnerVerificationRequired`, `partnerSelfieRequired`), not an enforced rule, and there is **no background-check** process in the code. A guarantee cannot rest on an optional switch, so I used "Professional service providers". If you later make verification mandatory and can show it, this can be reinstated.
Not changed: "Verified" badge on the private booking page (it reflects a partner's selfie status for that booking), and the warranty text may be a genuine business policy — if it is, restore it from `serviceDetails.ts` after confirming it with whoever owns the policy.
Regression guard: `src/seo/claims.test.ts` scans public page sources and all route metadata/JSON-LD for ratings, response-time and completion-time promises, "verified/certified/trusted", guarantee/warranty, superlatives and unverified product claims.

## 3. Accessibility
Lighthouse accessibility is **100** on every tested page and form factor (home, both category pages, beauty, policies, contact, register, delete-account; mobile and desktop; median of 3 runs). Before Phase 4: 85–96.

* **Contrast (WCAG AA)**: brand green `#22A06B` is 3.3:1 with white. Kept the palette: fills carrying white text use the palette's own deeper green (`--color-primary-dark #15803D`, 5.0:1); green *text* on light surfaces uses it too, while the bright green stays on dark surfaces (6:1 on `#0A0A0A`). Muted grey `#6B7280` (4.4:1 on the page background) → `#5B6472` (5.5:1). Footer/nav translucent whites raised (4.5 → 7:1). Admin theme colours still apply at runtime.
* **Carousel controls**: 7 px dots now have 24×24 px hit areas (visible dot unchanged), `aria-label`, `aria-current`.
* **Keyboard/focus**: global `:focus-visible` indicator (2 px, 3:1 on both light and dark surfaces, `!important` so `focus:outline-none` components still show it), **skip link** to `#main-content`, `prefers-reduced-motion` respected, search bar gets a focus ring.
* **Labels / screen readers**: search and pincode inputs labelled; the registration form's labels were not associated with their inputs (real bug) — fixed with `htmlFor`/`id` + `autoComplete`; mobile menu button has `aria-label`/`aria-expanded`; heading order fixed (footer and card headings).
* **Checked in real Chrome at 375 / 768 / 1280 px on 7 pages (`scripts/verify-a11y.mjs`, 252 checks)**: one `<h1>`, `lang=en-IN`, landmark, every control has an accessible name, no target < 24×24 px (excluding inline text links), every image has `alt`, inputs labelled, no horizontal overflow, first Tab stop = visible skip link and it moves focus, every Tab stop (40 per page) is visible, named and shows a focus indicator. **Not a substitute for testing with a real screen reader (NVDA/VoiceOver), which was not done.**

## 4. Prerender reliability audit
| Concern | Result |
|---|---|
| Snapshot validation | New `src/prerender/validate.ts`: shape/range checks per service (https-only image URLs, price range, name length), >10 % malformed ⇒ reject; policies ≥ 100 chars; contact e-mail/phone format; no active service / no public category ⇒ reject; freshness (< 24 h, not future). 34 tests. |
| Freshness | strict (CI) build never reuses a cached snapshot; local builds may reuse one < 24 h old (logged). |
| Temporary API failure | strict: fail, keep last release. Verified by experiment (above). |
| Service/category additions | appear on the next build (tested through `planSite`). |
| Removals | a removed category is simply not built ⇒ nginx answers **404**. Redirects only via curated `config/redirects.json` (301 only to a built, indexable, equivalent page — never to `/`, no chains, no live-page shadowing, reason required) → generated nginx maps; permanently discontinued content → **410** via `qq-gone.map`. The build lists every URL that disappeared since the previous release. |
| Policy updates | page content + `lastmod` follow the API's `updatedAt`. |
| Canonical / sitemap consistency | `verify-seo` 668 checks (canonical = sitemap URL, one canonical, no private URLs, unique titles/descriptions, internal links resolve). |
| Hydration | 55 checks in Chrome (JS off: content present; JS on: zero console/page errors) with the API **up and down**. |
| **Personal / internal data in public HTML** | Found and fixed: category/beauty pages embedded the **full** API service object (commission %, pricing-rule key, learned durations, skill tier, packing role, popularity score, fee overrides). Now an **allow-list** (`publicService`): a new API field is private by default. Tests plant hostile internal fields, phone numbers and e-mails in the snapshot and assert none reach any page; the only e-mail/phone allowed anywhere is the admin-configured public support contact. |
| Authenticated responses cached publicly | The snapshot requests send no credentials (test asserts: GET only, no Authorization/Cookie/credentials, only 6 public endpoints); only the public subset of `app-config` is kept (no payment keys, pricing, emergency flags — tested). Private routes are an empty shell with `no-cache` and `X-Robots-Tag`. `/api` is not served by the web host. |
| Safe serialization / injection | Embedded JSON escapes `<`, `>`, `&` (cannot close its `<script>`); head tags escape attributes; JSON-LD escapes `<`; React escapes text. 16 tests feed `</script>…`, `"><img onerror>`, `<svg onload>`, `<!--`, template-injection strings, an `javascript:` social link and assert nothing executable appears; source test forbids `dangerouslySetInnerHTML`/`innerHTML =`. |
| Policy page without data | renders a spinner (not an invented policy) and is built `noindex`; strict builds refuse to publish it. |

## 5. Nginx
**What I could and could not inspect.** I cannot read the droplet. I used (a) the live HTTP responses (headers prove nginx 1.30.7, the exact CSP and security headers, that assets are neither compressed nor cache-headed), and (b) the reference file in the backend repo. They differ, so the candidate is built on the reference structure with the **live headers/CSP copied verbatim** into a snippet; before applying, merge it against the real file found with `sudo nginx -T`.

**Candidate:** `deploy/nginx/quickqare.conf.candidate` (+ `snippets/`), **minimal diff:** `deploy/nginx/quickqare.conf.diff` (vs the backend repo's reference file).

**Validation (real nginx 1.30.7 — the production version — in an isolated sandbox):** `node deploy/nginx/test/run-nginx-tests.mjs --nginx <nginx.exe>` → **`nginx -t` OK and 70/70 behavioural checks**: http→https and www→apex single hop with query kept (utm/gclid survive); `/terms/`→`/terms`, `/index.html`→`/`, `*.html` not directly reachable; real 404 + `X-Robots-Tag: noindex` with the shell body and all security headers; private routes 200 + `noindex, nofollow`; `/api/*` on the web host = 404 JSON; dot-files never served, `/.well-known/` served; redirect and 410 maps; gzip on HTML/JS/sitemap; immutable assets/images; 1 h robots/sitemap; **API**: 122 KB catalogue → 3.7 KB gzip, `Vary` keeps `Origin`, authenticated responses **not** compressed, app 503 JSON passes through, **WebSocket upgrade tunnels bytes both ways**, backend down ⇒ maintenance page with `Retry-After` for 502/504 only.
Genuine defects the sandbox found: (1) the reference file's `error_page 502 504 = 503` is **invalid** (`=503` required) — it fails `nginx -t`; (2) `map_hash_bucket_size` must be raised for URL-keyed maps; (3) relative redirects would carry the wrong port — targets are now absolute; (4) a bare `return 410` ignores `error_page` — the 410 body is inline.
Limits: sandbox is the **Windows** build of the same version (Linux differences: case-sensitive file names — `/Terms` → 404 is asserted only on Linux; `listen … http2` emits a deprecation warning in 1.30, harmless and identical to the live syntax); the candidate was not tested against your real certificate paths or any config you have that I cannot see.

## 6. Deployment safety
Scripts (all `bash -n` clean): `deploy/web-release.sh` (prepare / activate / rollback / status / prune; lock; validation; legacy-layout migration only with `MIGRATE=1`; refuses to delete outside `releases/`), `deploy/web-healthcheck.sh`, `deploy/nginx-backup.sh`, `deploy/nginx-apply.sh` (manual, auto-restores on `nginx -t`/reload failure). 27 behavioural tests (`scripts/web-release.test.mjs`): a bad release (missing sitemap, not prerendered, no h1, wrong canonical, indexable shells, foreign manifest, leaked `.env`/key, half-copied assets) is refused and the live site is untouched; rollback; lock/stale-lock; pruning never removes current/previous; this found and fixed a real ordering bug (legacy migration refusal left an orphan release).
**Limit:** this Windows host has no symlink privilege, so locally the test-only copy mode ran; the real `ln -sfn` + `mv -T` switch is exercised in CI on Linux and by the staging rehearsal below. No working-tree restoration commands were used anywhere; rollback is a symlink switch, never a Git operation.

## Required secrets, variables, permissions (names only)
| Where | Name | Purpose |
|---|---|---|
| web repo → Secrets | `DO_HOST`, `DO_USER`, `DO_SSH_KEY` | SSH to the droplet. Use a **dedicated unprivileged user** that owns only `/var/www/quickqare-web` (no sudo; the symlink switch needs no nginx reload). |
| web repo → Secrets | `DO_KNOWN_HOSTS` | pinned droplet host key (`ssh-keyscan` once, verify the fingerprint out of band) — the workflow never trusts on first use. |
| web repo → Variables | `WEB_DEPLOY_ENABLED` (`true` to activate), `WEB_DEPLOY_PATH` (optional), `WEB_DEPLOY_MIGRATE` (`1` for the first deploy only) | |
| web repo → Environment `production` | optional required reviewers | human approval for every release |
| backend `.env` | `WEB_REBUILD_ENABLED`, `WEB_REBUILD_GITHUB_REPO` (`Quickqare/quickqare-web`), `WEB_REBUILD_GITHUB_TOKEN` | **fine-grained PAT, only the web repository, only "Actions: Read and write"**; optional `WEB_REBUILD_WORKFLOW/REF/DEBOUNCE_MS/MAX_WAIT_MS/MIN_INTERVAL_MS` |

## Deployment commands, in execution order (all manual, none run)
1. **Review & approve** this phase; commit/push the web and backend changes (backend: normal CI deploy path, notifier stays off).
2. On the droplet, as an admin: `sudo deploy/nginx-backup.sh` → note the backup path. Find the real config: `sudo nginx -T | grep -n 'configuration file'`.
3. **Staging rehearsal of the release script** (proves the real symlink switch): `export WEB_ROOT=/var/www/qq-staging`, build a release locally, `rsync` it to `$WEB_ROOT/releases/rehearsal-001.incoming/`, run `web-release.sh prepare|activate|rollback|status`; delete the staging dir.
4. Merge `deploy/nginx/quickqare.conf.candidate` into the real file (`deploy/nginx/quickqare.conf.diff` shows exactly what changes; the CSP/headers snippet must equal what the live file sends), then `sudo deploy/nginx-apply.sh <merged-conf> <live-conf>` (auto-restores on failure). Copy `reports/nginx/*.map` after any change to `config/redirects.json`.
5. Create the deploy user, `mkdir -p /var/www/quickqare-web/{bin,releases}`, set GitHub secrets/variables above. Set `WEB_DEPLOY_MIGRATE=1`.
6. Set `WEB_DEPLOY_ENABLED=true`, run the workflow once by hand (**Actions → Rebuild and deploy website → Run workflow**, reason `first-release`). Watch: build job green → (approval) → deploy → health check.
7. Verify: `deploy/web-healthcheck.sh https://quickqare.in`; the Phase 3 checklist table; Search Console/Bing steps from `phase-3-deployment-checklist.md`.
8. Set `WEB_DEPLOY_MIGRATE` back to `0` (or delete it).
9. Only then enable the notifier: backend `.env` `WEB_REBUILD_ENABLED=true` + repo + token; edit a policy in the admin panel and confirm one run starts ≈ 5 minutes later.

## Backup and rollback
* **Site:** every release is kept (6). Roll back in seconds: `ssh <user>@<host> 'WEB_ROOT=/var/www/quickqare-web /var/www/quickqare-web/bin/web-release.sh rollback'` (previous) or `… rollback <release-id>`. The workflow does this automatically when the post-deploy health check fails. `status` lists releases.
* **nginx:** `deploy/nginx-backup.sh` before any change (tar of `/etc/nginx` + `nginx -T`); `nginx-apply.sh` restores automatically on failure; manual restore: `sudo tar -xzf /var/backups/nginx/nginx-<ts>.tar.gz -C / && sudo nginx -t && sudo systemctl reload nginx`.
* **Stop automation immediately:** set `WEB_DEPLOY_ENABLED` to anything but `true` (all jobs skip) and/or `WEB_REBUILD_ENABLED=false` in the backend.
* **Old behaviour:** the first activation keeps the old plain `dist/` as `releases/legacy-<ts>`, so `rollback legacy-<ts>` restores today's site exactly.
* **Uncommitted work:** nothing here modifies Git history or the working tree beyond adding files; no restore/reset/clean commands exist in any script or workflow.

## Remaining production blockers / decisions
1. **Nobody has run the workflow or the release script on the real droplet** — do the staging rehearsal (step 3) first.
2. **Web deploy path unknown**: confirm how the site is deployed today so the first run (`MIGRATE=1`) and the nginx root match; the candidate assumes `/var/www/quickqare-web/dist`.
3. **nginx**: the live file was not readable; merge the candidate by hand (the diff is small) — the sandbox validated the candidate, not your server.
4. **Certificate must cover `www.quickqare.in`** for the www → apex redirect (HTTPS side).
5. **Compression on the API host** is in the candidate; it is the biggest network win (256 KB → ~15 KB catalogue).
6. **Owner decisions**: confirm whether "warranty" is a real policy; whether partner verification should become mandatory; privacy-policy text and GTM publication (unchanged from Phase 2D); rebuild approvals (`production` environment reviewers).
7. Not tested: a real screen reader; real-user Core Web Vitals (no field data exists); the GitHub workflow itself (parsed and unit-checked, never executed — GitHub-hosted runners were not used); the backend notifier against the real GitHub API (mocked; a 204 is assumed from GitHub's documented behaviour).

## Production-readiness assessment
**Code and tests: ready.** 355 web + 794 backend tests pass, both builds succeed, strict-build failure paths proven, nginx candidate validated on the production version, accessibility and claims corrected. **Operations: not yet ready to switch on** — it needs the staging rehearsal, the manual nginx merge, the secrets, and one supervised first release. After that the automation is designed to fail safe (it can only ever keep the old site).

## Final Lighthouse (original pre-Phase-3 build → final Phase 4 build; median of 3, local emulation, lab data only)

| Page | Form | Perf | SEO | A11y | BP | LCP ms | FCP ms | CLS | TBT ms | Requests | Transfer KB | JS KB | Img KB |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| / | mobile | 74 → 98 | 92 → 100 | 85 → 100 | 96 → 96 | 7021 → 2264 | 2016 → 1386 | 0 → 0 | 0 → 30 | 18 → 20 | 3047 → 487 | 147 → 100 | 2634 → 107 |
| /category/ac | mobile | 51 → 99 | 92 → 100 | 86 → 100 | 93 → 93 | 7692 → 2042 | 1783 → 1292 | 0.767 → 0 | 0 → 27 | 13 → 18 | 1543 → 434 | 147 → 108 | 1130 → 56 |
| /privacy-policy | mobile | 87 → 100 | 91 → 100 | 86 → 100 | 96 → 96 | 1940 → 1514 | 1733 → 1139 | 0.234 → 0 | 0 → 36 | 6 → 8 | 162 → 107 | 147 → 89 | 0 → 0 |
| /beauty-for-women | mobile | 74 → 98 | 92 → 100 | 90 → 100 | 96 → 93 | 8970 → 2259 | 1777 → 1224 | 0 → 0 | 0 → 30 | 19 → 22 | 3752 → 534 | 147 → 102 | 3340 → 160 |
| / | desktop | 97 → 100 | 92 → 100 | 91 → 100 | 96 → 96 | 1208 → 523 | 534 → 343 | 0 → 0 | 0 → 0 | 18 → 20 | 3047 → 487 | 147 → 100 | 2634 → 107 |
| /category/ac | desktop | 81 → 100 | 92 → 100 | 93 → 100 | 96 → 96 | 1521 → 472 | 530 → 320 | 0.272 → 0 | 0 → 0 | 13 → 18 | 1542 → 434 | 147 → 108 | 1130 → 56 |
| /privacy-policy | desktop | 95 → 100 | 91 → 100 | 93 → 100 | 96 → 96 | 579 → 381 | 490 → 301 | 0.132 → 0 | 0 → 0 | 6 → 8 | 162 → 107 | 147 → 89 | 0 → 0 |
| /beauty-for-women | desktop | 86 → 100 | 92 → 100 | 96 → 100 | 96 → 96 | 2586 → 509 | 525 → 289 | 0 → 0 | 0 → 0 | 19 → 22 | 3752 → 534 | 147 → 102 | 3340 → 160 |

Best-practices on `/beauty-for-women` mobile reads 93 (was 96): the only flagged item is the logged-out `GET /api/auth/me` 401 console line, which varies by run.
