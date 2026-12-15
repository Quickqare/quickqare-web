# Phase 3B — Rendering and crawlability

## Decision: build-time prerendering of the existing React/Vite app, with hydration

Everything public is rendered to static HTML files at build time by the **same React components** the browser runs, then hydrated in the browser. No framework migration, no Node server in production, no new runtime dependency (`sharp` is a build-time dev dependency for images only).

### Options compared

| | Static generation / build-time prerender (chosen) | SSR (Node server) | Hybrid (ISR-style) | Rewrite in Next/Remix/Astro |
|---|---|---|---|---|
| Crawler sees content without JS | yes | yes | yes | yes |
| Hosting | existing nginx, static files, ~free | needs a Node process, restarts, monitoring | static + a revalidation service | new runtime |
| TTFB / LCP | best (files + CDN-able) | server time per request | best | good |
| Fits the current backend | yes — build reads the public API once | adds a second API client at runtime | yes, more moving parts | big migration |
| Data freshness | as of last build (mitigated, below) | always fresh | fresh within TTL | fresh |
| Content that is truly dynamic | handled by the live fetch after hydration | native | native | native |
| Effort / risk | smallest; reversible | medium | high | highest |

QuickQare's public pages change rarely (catalog, prices and policies change a few times a week at most) and the booking/account screens are private (no SEO value). A prerender covers all SEO needs; SSR would add a server to operate for no ranking benefit. If thousands of location/service pages arrive later, the same planner scales to them (a build renders ~12 pages in ~2 s today) — Hybrid/ISR becomes worth reconsidering only when catalog changes must reach crawlers within minutes.

## How it works

```
npm run build
  1. node scripts/optimize-images.mjs    pictures → right-sized WebP + manifest        (Phase 3C)
  2. tsc && vite build                   client bundle, per-page chunks + manifest
  3. vite build --ssr src/entry-server   server bundle of the SAME app
  4. node scripts/prerender.mjs          snapshot API → render pages → write HTML, sitemap, report
```

`prerender.mjs`:
1. **Snapshot** (`scripts/lib/snapshot.mjs`): service catalog, the four policies, the public part of `/api/app-config` (contact details, social links, home theme). Cached in `.seo-cache/` (git-ignored).
2. **Plan** (`src/prerender/plan.ts`, pure, unit-tested): which pages exist, which data each embeds, which are indexable.
3. **Render** each page with `renderToString` inside `<StaticRouter>` — the real `Root` component.
4. **Write** `terms.html`, `category/ac.html`, … (no `dir/index.html`, so nginx never needs a trailing-slash redirect), each with its own `<head>` (title, description, canonical, robots, Open Graph, JSON-LD), the rendered markup in `#root[data-prerendered]`, the page's data as `<script type="application/json" id="__QQ_DATA__">` and `<link rel="modulepreload">` for its page chunk (+ a preload of its LCP picture).
5. Also writes `404.html` and `app-shell.html` (client-only shells carrying `noindex`), `sitemap.xml`, and `reports/seo-report.json` (a build artefact, not published) (every page, indexability, lastmod, problems).

### Hydration

`src/main.tsx` reads the embedded data, seeds the catalog/policy/config stores, **loads the page chunk first**, then `hydrateRoot`. Result: the first client render is byte-identical to the server render, nothing is replaced, no spinner flashes. Hydration errors were checked in an unminified React build on every prerendered page (zero), and React error #418/#425 checks on the production build (zero). Rules that keep it identical:

* Browser-only state is read **after mount**, never during render: saved location label and the first-visit location prompt (HomePage), the saved cart (`CartContext`), cookie banner and analytics tracker (mounted flag in `App`), `window.location` in `safeExternalUrl` (fixed origin).
* The login state is unknown at first paint (`loading`), so the navbar renders a fixed-width empty slot instead of "Login" for everyone, then fills it in.
* Search-engine content = user content: the prerender and the browser run the same components with the same data; there is no user-agent switch anywhere.

## What a crawler gets without JavaScript (verified with JS disabled in Chrome)

| Page | h1 | links in HTML | notes |
|---|---|---|---|
| `/` | yes (visually hidden) | 26 | category tiles, popular services with prices, highlights, how-it-works, footer |
| `/category/ac` | "AC" | 15 | every service name/description/price |
| `/beauty-for-women` | yes | 15 | all beauty services |
| `/terms` etc. | yes | 18 | full policy text + "Last updated" date |
| `/contact-us` | yes | 19 | real e-mail/phone from the public config |

Breadcrumbs exist as visible links on category/policy/contact pages and as `BreadcrumbList` JSON-LD.

## Internal navigation (step 9)

Category tiles, the Beauty tile, Highlights and search results were `<button onClick={navigate}>`; they are now `<Link>` → real `<a href>` (`/category/ac`, `/category/ac?service=<id>`). A category with nothing bookable keeps its "coming soon" button (there is no page to link). Footer, policy cross-links and breadcrumbs were already links. Verified: every internal `href` in every built page resolves (656-check verifier); the pages are reachable from home in one click (orphans: none). Booking modals, the cart, login and the pincode prompt behave as before (flows re-tested in Chrome with a stubbed API).

## Dynamic content and backend resilience (step 10)

| Situation | Behaviour |
|---|---|
| Normal | prerendered snapshot paints first, live data replaces it (catalog refresh runs when the browser is idle, ≤ 3 s, so a 250 KB response does not compete with first paint) |
| API down while browsing | public pages keep their content (tested: `/api` returning 404 → home, categories, beauty, policies, contact all render, no error boxes). Policy pages keep the build-time text with its own "Last updated" date instead of an error. |
| API down **at build time** | live data is used if possible; otherwise a snapshot < 24 h old fills the gap (logged); otherwise the affected pages are emitted **noindex and left out of the sitemap**, and listed in `reports/seo-report.json` (a build artefact, not published). `--strict` (or `SEO_STRICT=1`) makes the build fail instead. Nothing is invented: no placeholder policy, no price, no availability. |
| Stale data | every policy page shows the policy's own `updatedAt`. Prices/availability on prerendered pages are refreshed live in the browser; location-specific availability (pincode) is never baked in. |

Today's check (build log): services 100, 4/4 policies, app-config OK, `problems: []`.

The "Terms failed to load locally" problem from the earlier preview was **CORS**, not missing content: the production API answers `500 Internal Server Error` to browsers on a non-allowed `Origin` (reproduced with curl). On production the same call works (200). This is why local testing must proxy `/api` server-side.

## Keeping the static pages fresh (needs an owner decision)

Static pages only change on rebuild. Recommended, in order of effort: (1) rebuild + deploy from the deploy script already used for the web app; (2) a nightly rebuild (cron on the droplet); (3) call the same deploy after an admin publishes a catalog/policy change. The build is idempotent and ~25 s with warm image cache.

## Future SEO scalability

* New page types: add a row to `ROUTE_POLICIES`, a `metaForPath` branch, a planner entry — sitemap, canonical, robots, verifier follow.
* **Service landing pages** (`/category/ac/<service>`) and **Kolkata location pages** (`/kolkata/<area>`): not generated now (no thin/unsupported pages). The catalog has real service names/prices to build service pages from; location pages need real, verified area/coverage data first.
* Structured data: typed builders exist (`src/seo/jsonld.ts`); add `Service`/`LocalBusiness` only with verified address, hours and reviews.
* Blog/education: markdown → same planner.
* Multilingual: `html lang` and `og:locale` are centralised; add `hreflang` alternates in `buildHeadTags` when a second language exists.

## Files

New: `src/entry-server.tsx`, `src/Root.tsx`, `src/seo/*`, `src/prerender/*`, `src/data/publicData.ts`, `src/lib/{lazyPage,publicCatalog,limits,imageVariants}.ts(x)`, `src/pages/NotFoundPage.tsx`, `scripts/{prerender,optimize-images,serve-dist,verify-seo}.mjs`, `scripts/lib/*`.
Changed: `index.html` (head marker, favicon), `src/main.tsx` (hydrate), `src/App.tsx` (lazy pages, 404 route, no global auth spinner), pages/contexts listed in `phase-3-deployment-checklist.md`.
