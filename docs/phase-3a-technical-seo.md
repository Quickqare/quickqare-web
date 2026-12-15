# Phase 3A — Technical SEO foundations

Status: implemented and verified locally; **not committed, not deployed**. Production nginx, DNS, GTM and analytics settings were not touched. Baseline: tag `pre-phase-3` (commit `472a053`, the pushed Phase 2D state).

Findings addressed (from `QuickQare_Phase_1_SEO_Audit.pdf`): QQ-001 (one title/description everywhere), QQ-003 (robots.txt), QQ-004 (sitemap), QQ-005 (www / canonicals), QQ-006 (private pages indexable), QQ-007 (soft 404s), QQ-011 (Open Graph), QQ-021 (placeholder brackets in the entity name).

## What was already in place (not repeated)

Phase 2 analytics/consent (174 tests), lazy Razorpay, sensitive-route measurement exclusion. All kept and still passing; analytics stays **off** in a default build (`VITE_ANALYTICS_ENABLED` unset), advertising consent stays denied, Clarity stays paused, no CSP origin was added.

## 1. robots.txt — `public/robots.txt`

```
User-agent: *
Allow: /
Sitemap: https://quickqare.in/sitemap.xml
```
* Everything public (including JS/CSS/images) is crawlable.
* Private screens (`/cart`, `/bookings…`, `/profile`, `/complaints…`, `/referral`) are **deliberately not disallowed**: a crawler can only obey a `noindex` it is allowed to fetch. They are protected by login, not by robots.txt (which is only a hint).
* Served as `text/plain` by a real file; the nginx example refuses to fall back to the SPA for it. (Today production returns the home page HTML for `/robots.txt` — audit QQ-003.)

## 2. sitemap.xml — generated at build, never hand-edited

`scripts/prerender.mjs` → `src/prerender/plan.ts`. A page is in the sitemap only if **all** hold: route policy says `index` and `sitemap`, the page was built from real data (not "degraded"), and its own metadata says indexable.

Today (12 pages built, 11 in the sitemap): `/`, `/beauty-for-women`, `/category/ac`, `/category/mehendi`, `/category/plumbing`, the four policies, `/contact-us`, `/register-professional`.

Excluded on purpose: cart, bookings, profile, complaints, referral (private); `/delete-account` (reachable, but a utility page → `noindex`); login/payment screens (they are modals/steps, not URLs); the bundled beauty categories (their content lives on `/beauty-for-women`); the Celebration/cake category (discontinued, nothing bookable); any category with no active service; internal search (client-side only, no URL); every URL with a query string; error pages.

`<lastmod>` is written only when the API states a real date: services' `updatedAt` (newest in the category) and the policies' `updatedAt`. Home, contact and register have none and therefore no `lastmod` — nothing is invented.

Future pages: add a route policy (`src/seo/routes.ts`) and a planner entry (`planSite`); the sitemap, robots meta, canonical, metadata validation and the verifier pick them up. Over 50,000 URLs a sitemap index would be needed (not relevant now).

## 3. Canonical URL architecture

* Preferred origin: **`https://quickqare.in`** (apex, https). Verified live today: `http://quickqare.in/` → 301 → `https://quickqare.in/`; `https://www.quickqare.in/` answers **200 with content** (duplicate host, QQ-005).
* `canonicalPath()` (`src/seo/site.ts`) lower-cases, decodes, collapses `//`, removes the trailing slash, drops query and fragment. One function feeds `<link rel="canonical">`, `og:url`, the sitemap and the tests.
* **Tracking parameters** (`utm_*`, `gclid`, `gbraid`, `wbraid`, `fbclid`, `msclkid`, `ttclid`, `_ga`, `_gl`…) are never redirected away — the address bar keeps them so analytics attribution survives — and never appear in a canonical or the sitemap.
* Production redirect rules are in `deploy/nginx.web.conf.example` (not applied): `http://(www.)quickqare.in` → `https://quickqare.in` and `https://www.…` → apex in **one hop** each; `/path/` → `/path`; `/index.html` → `/`; `/page.html` → 404. All are `301` (`permanent`) with the query string preserved. No chain, no loop (the apex server block has no redirect to itself).
* Case: nginx cannot lower-case a path without extra modules, so `/Terms` is a 404 (status) and the SPA behind the 404 shell renders the right page for people with a lower-case canonical. Real links are all lower-case. Recorded as a limitation.

## 4. Indexation policy — `src/seo/routes.ts` (one table)

| Route | Indexation | Sitemap | Prerendered | Why |
|---|---|---|---|---|
| `/`, `/beauty-for-women`, `/category/:slug` | index | yes | yes | public service content |
| `/terms`, `/privacy-policy`, `/refund-policy`, `/anti-discrimination-policy` | index | yes | yes | legal pages must stay public |
| `/contact-us`, `/register-professional` | index | yes | yes | public pages |
| `/delete-account` | noindex,follow | no | yes | must stay public (app-store requirement), not search content |
| `/cart`, `/bookings`, `/bookings/:id`, `/profile`, `/complaints`, `/complaints/new`, `/referral` | **noindex, nofollow** | no | no | private / transactional |
| anything else | 404, noindex | no | — | no soft 404 |

A unit test parses `App.tsx` and fails if a `<Route>` exists without a policy. `noindex` is delivered **three ways** so it is visible without JavaScript: `<meta name="robots">` in the served HTML (`app-shell.html`), the `X-Robots-Tag` header (nginx), and again client-side after navigation. Private pages' metadata never contains the URL (booking ids) — `og:url`/canonical are omitted for them (found and fixed by a test).

## 5. Metadata system — `src/seo/*`

* `meta.ts`: `PageMeta` type → `buildHeadTags()` (title, description, robots, canonical, Open Graph, Twitter card, JSON-LD) → `renderHeadTags()` (static HTML) or `applyHeadTags()` (browser). `validateMeta()` enforces title ≤ 65 chars incl. brand, description 50–165.
* `pages.ts`: `metaForPath()` — the single function for every route; used by the browser and by the prerender, so static and client tags are identical.
* `Seo.tsx`: `<RouteSeo/>` applies tags after each SPA navigation, replacing only tags it owns (`data-qq-seo`); unrelated `<head>` content is untouched.
* Language: `<html lang="en-IN">`, `og:locale en_IN`.
* Social image: `public/og/quickqare-og.jpg` (1200×630, brand text only — no claims).
* Structured data (typed builders in `jsonld.ts`): `Organization` (name, **legalName QAREHUB TECHNOLOGIES PRIVATE LIMITED**, url) and `WebSite` on the home page; `BreadcrumbList` on category, beauty, policy, contact and register pages. **No** ratings, reviews, offers/prices, opening hours or addresses — none are verified. A test fails if metadata contains rating/review/superlative/price/response-time wording.
* All titles and descriptions are unique (tested for every public route).

## 6. Status codes and error handling

| Request | Result |
|---|---|
| any built public page | 200, real HTML |
| private routes | 200 (login gate in the app) + `X-Robots-Tag: noindex, nofollow` |
| unknown URL, unknown category, `/index.html`-style duplicates, `*.html`, `/wp-login.php`, `/.env` | **404** + `X-Robots-Tag: noindex` (body = `404.html`, a client-only shell) |
| `/api/*` on the web host | **404 JSON** (never the SPA) |
| `/robots.txt`, `/sitemap.xml` | real files with correct types |
| `/path/`, `/index.html`, `http://`, `www` | 301 (single hop) |

Inside the app the `*` route now renders a real **Not found** page instead of silently redirecting to `/` (the old behaviour was the soft-404 source). Verified locally by `scripts/verify-seo.mjs --base …` (656 checks) against `scripts/serve-dist.mjs`, which implements the same rules as the nginx example. **The nginx file itself was not syntax-tested** (no nginx available): run `nginx -t` first.

Trade-off of the 404 shell: a category created after the last build answers 404 to crawlers (but works for people, because the shell boots the SPA) until the next build — see the rebuild-trigger advice in `phase-3b-rendering.md`.

## Content findings to decide (not changed by this phase)

* The home page and its default banners say "Verified pros. 2-hour response", "Background-checked experts" and show a "★ 4.8 Rated" pill. There is no evidence for these in the repo (audit QQ-020). They are now in the static HTML and therefore visible to crawlers. Remove or substantiate them before any rich-result markup is added.
* Colour contrast and 7 px carousel dots still fail Lighthouse accessibility checks (design decisions).
* `GET /api/auth/me` returns 401 for logged-out visitors; Chrome logs it as a console error (Lighthouse "errors in console"). A cheaper "am I logged in" signal would remove it; backend change, not attempted.
