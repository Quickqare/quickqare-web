# Phase 3C — Website performance

Lab (Lighthouse) numbers below are **laboratory measurements on a local emulation of production**, not field data. No CrUX/real-user data exists for quickqare.in yet (PageSpeed shows "No Data"), so **no field Core Web Vitals improvement is claimed** and INP cannot be reported. Re-measure with PageSpeed Insights after deployment and watch Search Console → Core Web Vitals once traffic accumulates.

## Method (so before/after are comparable)

* Lighthouse 13 (`lighthouse` npm package, free), Chrome 159 headless, categories performance/accessibility/best-practices/SEO.
* **Mobile**: Lighthouse default (412×823, simulated slow-4G, 4× CPU slowdown). **Desktop**: Lighthouse desktop preset (10 Mbps, no CPU slowdown).
* **3 runs per cell, median reported.** Same machine, same Chrome, same time window.
* *Before*: the exact production build of the `pre-phase-3` commit, served by a local server that emulates today's production (static files, SPA fallback for every unknown URL, gzip), `/api` proxied server-side to the real `https://api.quickqare.in`.
* *After*: the new build served by `scripts/serve-dist.mjs` (the nginx rules in `deploy/nginx.web.conf.example`, gzip), same proxied API.
* The API response (`/api/services`, 256 KB) is **uncompressed in production today** and is left uncompressed in both measurements.
* Caveats: not the real network/CDN; real production is currently **slower than this emulation** because the live nginx sends JS/CSS/HTML **without compression and without cache headers** (verified with `curl`: the 487 KB JS bundle is served raw). Expect larger real-world gains than shown, but measure.

## Results (median of 3)

Each cell: before → after. Perf/SEO/A11y/BP are Lighthouse scores (0–100); LCP/FCP/TBT in ms; Transfer/JS/Img in KB (compressed transfer).

| Page | Form | Perf | SEO | A11y | BP | LCP ms | FCP ms | CLS | TBT ms | Requests | Transfer KB | JS KB | Img KB |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| / | mobile | 74 → 98 | 92 → 100 | 85 → 91 | 96 → 96 | 7021 → 2276 | 2016 → 1390 | 0 → 0 | 0 → 23 | 18 → 20 | 3047 → 487 | 147 → 100 | 2634 → 107 |
| /category/ac | mobile | 51 → 99 | 92 → 100 | 86 → 93 | 93 → 93 | 7692 → 2043 | 1783 → 1293 | 0.767 → 0 | 0 → 29 | 13 → 18 | 1543 → 435 | 147 → 108 | 1130 → 56 |
| /privacy-policy | mobile | 87 → 100 | 91 → 100 | 86 → 93 | 96 → 96 | 1940 → 1525 | 1733 → 1150 | 0.234 → 0 | 0 → 31 | 6 → 8 | 162 → 107 | 147 → 89 | 0 → 0 |
| /beauty-for-women | mobile | 74 → 98 | 92 → 100 | 90 → 96 | 96 → 96 | 8970 → 2262 | 1777 → 1222 | 0 → 0 | 0 → 41 | 19 → 22 | 3752 → 535 | 147 → 101 | 3340 → 160 |
| / | desktop | 97 → 100 | 92 → 100 | 91 → 91 | 96 → 96 | 1208 → 527 | 534 → 345 | 0 → 0 | 0 → 0 | 18 → 20 | 3047 → 487 | 147 → 100 | 2634 → 107 |
| /category/ac | desktop | 81 → 100 | 92 → 100 | 93 → 93 | 96 → 96 | 1521 → 461 | 530 → 320 | 0.272 → 0 | 0 → 0 | 13 → 18 | 1542 → 435 | 147 → 108 | 1130 → 56 |
| /privacy-policy | desktop | 95 → 100 | 91 → 100 | 93 → 93 | 96 → 96 | 579 → 383 | 490 → 303 | 0.132 → 0 | 0 → 0 | 6 → 8 | 162 → 107 | 147 → 89 | 0 → 0 |
| /beauty-for-women | desktop | 86 → 100 | 92 → 100 | 96 → 96 | 96 → 96 | 2586 → 511 | 525 → 293 | 0 → 0 | 0 → 0 | 19 → 22 | 3752 → 535 | 147 → 101 | 3340 → 160 |

Initial JavaScript (script files needed to start the page): **489 KB (147 KB gzip) → 303 KB (99 KB gzip) on `/`**, 264 KB (88 KB gzip) on policy/contact pages, 323 KB (107 KB gzip) on a category page. CSS unchanged (50 KB, 9 KB gzip, one render-blocking file).

Still failing in Lighthouse (not changed — each needs a design or backend decision): colour contrast on the green primary button (white on `#22A06B` ≈ 3.3:1) and a grey caption; 7 px carousel dots below the 24 px target size; one console error (`GET /api/auth/me` → 401 for logged-out visitors, normal but flagged by "errors in console").

## What was done

### 13. Images (the main problem: 2.6–3.3 MB of JPEGs per page, 7–9 s LCP)
* The catalog's pictures live on R2 and Cloudinary as 100–700 KB JPEGs shown in ~150–300 px cards. `scripts/optimize-images.mjs` (sharp, free) downloads each picture used by the public pages (170 today), writes **400 px and 800 px WebP** (quality 74, never upscaled) to `public/img/`, and a manifest. 51 MB of originals → 9 MB of both variants for the whole catalog; a typical page now loads 56–160 KB of pictures instead of 1.1–3.3 MB.
* `OptimizedImg` renders `srcset`/`sizes`, explicit `width`/`height` (no layout shift), `decoding="async"`, lazy below the fold, and falls back to the original URL if a file is missing (new pictures uploaded after the build still show).
* File names carry a content version (`<urlhash>-<width>.<sha1[:8]>.webp`) → served **immutable for a year** without ever going stale.
* **LCP picture**: the first tile image is `loading=eager`, `fetchpriority=high`, and a `<link rel="preload" as="image" imagesrcset imagesizes>` is written into the page's HTML — never lazy.
* Alt text: every `<img>` in prerendered pages has an `alt` (verified); service images use the service name; decorative backgrounds use `alt=""`.
* Own-origin images also remove the third-party image hosts from the critical path (no DNS/TLS to r2.dev/cloudinary for first paint).
* Not changed: photos inside the full-screen zoom viewer stay full-size by design; the owner's uploaded originals remain untouched on their CDNs.

### 14. JavaScript
* **Route-level code splitting**: every page is its own chunk (`lazyPage`), prerendered pages preload their chunk from the HTML. Booking modal, booking status (and socket.io), cart, profile, complaints are no longer in the first download. `MAX_MEHENDI_HANDS` moved to `lib/limits` so the category page no longer drags the 26 KB booking modal along.
* No unused dependency found: `axios`, `react`, `react-dom`, `react-router-dom`, `socket.io-client` are all used (socket.io only inside the booking-status chunk). Nothing duplicated; no dependency added to the browser bundle. `sharp` is a build-time dev dependency.
* Razorpay stays lazy (Phase 2D); verified again on the new build (0 requests before Pay, loads on Pay, retry/cancel/verify paths unchanged).
* The service catalog is now one shared store: no repeated 256 KB fetch per page, 60 s freshness, refresh deferred to browser idle (≤ 3 s) when the page already shows the build-time catalog.
* Hydration replaces client rendering for prerendered pages, removing the old "spinner → fetch → render" waterfall.

### 15. CSS and fonts
* **Fonts**: the site uses the system font stack (`-apple-system, Segoe UI, Roboto`) — there are **no web fonts** to subset/convert or `font-display` to tune, and no font requests.
* **CSS**: Tailwind already purges to classes used in `src/` (50 KB, 9 KB gzip, one file). Chrome coverage shows 7–17 KB used per route; the rest belongs to other routes/hover/modal states, so it cannot be removed safely without per-route CSS splitting (not attempted: risk > 2 KB gain). The 9 KB file is render-blocking by design (inlining it was measured as 0 ms potential saving by Lighthouse).
* Layout stability: CLS **0.767 → 0** on category pages and 0.234 → 0 on policy pages (content is in the first paint; images have intrinsic sizes; the navbar auth slot has a fixed width).

### 16. Network and caching
* One HTML request per page with the content in it; hashed JS/CSS/images immutable for a year; HTML `no-cache` (revalidated).
* Requests on first load of `/`: 18 → 20 but **3.0 MB → 0.49 MB**; policy page 6 → 8 requests, 162 KB → 107 KB.
* `rel=preconnect` to the API origin is emitted when the build sets `VITE_API_BASE_URL` (the session probe fires at startup).
* Never publicly cached: HTML is `no-cache`; `/api` is not served by this host (404) and the API's own headers are untouched; private screens are an empty shell (no customer data in any cached file); `Cache-Control` immutable applies only to content-hashed assets.
* **Production nginx recommendations** (`deploy/nginx.web.conf.example`): gzip (+ optional Brotli), immutable caching for `/assets` and `/img`, `no-cache` HTML, real 404s. **Also for `api.quickqare.in`** (separate server block, not in this repo): enable gzip for `application/json` — `/api/services` is 256 KB uncompressed on every catalog refresh and gzips to 14.7 KB (94% smaller; measured on today's response). This is the largest remaining network cost.

### 17. Third-party scripts (audit, nothing weakened)
| Script | Default build | Analytics build | Notes |
|---|---|---|---|
| Google Tag Manager / GA4 | **not loaded** (`VITE_ANALYTICS_ENABLED` unset) | only after Analytics consent, never on sensitive routes | unchanged from Phase 2D; GTM container still unpublished |
| Microsoft Clarity | not loaded | not loaded | **paused**; needs reload-on-sensitive-route before unpausing |
| Razorpay | loaded on demand at Pay | same | unchanged |
| Advertising signals | denied | denied | locked in code |
| Image CDNs (R2, Cloudinary) | now only as fallback | same | pictures served from our origin |
| Others | none | none | no fonts, no chat widget, no pixels |

Measured: a default-build first visit contacts **zero third-party hosts** (Phase 2D e2e re-run on the new analytics build: banner shown, no GTM before consent, `gcs=G101` after, nothing on `/cart`, cross-tab withdrawal and payment flows all identical). CSP: unchanged — no origin added; same-origin `/img` is covered by `img-src 'self'`.

### 12. Core Web Vitals (lab only)
LCP ≤ 2.5 s on mobile was reached on all four measured pages in the emulation (now 1.5–2.3 s; before 1.9–9.0 s); CLS 0 everywhere (was up to 0.77); TBT ≤ 41 ms. INP cannot be measured in the lab; the page does little work on interaction (no heavy handlers added). Field data: none yet.

## Reproduce
```
npm run build                      # images → client → ssr → prerender (live API needed; see phase-3b)
npm run serve:dist                 # local stand-in for nginx on :4181 (add --api-proxy https://api.quickqare.in)
npm run verify:seo                 # file checks;  node scripts/verify-seo.mjs --dir dist --base http://127.0.0.1:4181 for HTTP checks
```
Lighthouse: `npx lighthouse http://127.0.0.1:4181/ --preset=perf` (mobile default) etc.
