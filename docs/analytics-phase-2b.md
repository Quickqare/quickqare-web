# Analytics & consent — Phase 2B (frontend)

Status: **built and tested locally, OFF by default, not deployed, not committed.**
Nothing here activates tracking. Three independent locks must all be opened:

1. Build flag `VITE_ANALYTICS_ENABLED=true` (unset ⇒ no banner, no GTM, no events, no footer link, CSP unchanged).
2. Visitor consent (nothing loads or is pushed until they accept).
3. GTM container `GTM-P8PMLQMK` published (currently an unpublished draft, so it serves nothing).

## How it works

| Piece | File | Behaviour |
|---|---|---|
| Consent state | `src/consent/consent.ts` | Consent Mode v2 defaults: all four signals `denied`. Versioned (`v:1`), expires (180 days, `VITE_CONSENT_MAX_AGE_DAYS`), validated on read, cross-tab sync via `storage` event, works without localStorage (memory only). `ad_personalization` is **always** denied. |
| Banner | `src/consent/ConsentBanner.tsx` | Accept all / Reject non-essential / Manage → Save. Non-modal card, `z-[45]` (below login/booking modals at `z-50`), 44px targets, stacks on mobile, Escape closes a *re-opened* panel, focus moves in on re-open and back on close. Footer **Cookie settings** re-opens it with the saved choice. |
| Vendor loading | `src/analytics/vendors.ts` | GTM is **not requested at all** until analytics or advertising is granted (basic Consent Mode). Only `GTM-P8PMLQMK` can load; `GTM-MNV6NKTQ` and malformed ids are refused. On withdrawal: `_ga*`, `_gid`, `_gcl_*`, Clarity cookies are cleared and Clarity is told `consent=false`. |
| Event gateway | `src/analytics/track.ts` | Per-event **allow-list**: unknown events, unknown params, wrong types/lengths/formats, nesting, PII-looking text → whole event rejected. Params can never override `event`. `purchase`, `booking_completed`, `booking_cancelled`, `refund` are refused in the browser (server-side only). Pushes only with analytics consent. |
| Page views | `src/analytics/AnalyticsRouteTracker.tsx` | One `page_view_spa` per route (initial load included), deduped; re-sent when analytics consent is granted mid-session. Path is sanitised (no query/hash; ids → `:id`), so booking ids never reach GA4. |
| Sensitive UI | `data-clarity-mask="True"` | On Login modal, Booking modal, pincode/location modal, every login-gated route, `/delete-account`, `/register-professional`. Route list for GTM trigger exclusion: `page_sensitive` flag in `page_view_spa`. |

Only `page_view_spa` is wired to the app. The other 13 client events are validated and ready; wiring them is Phase 11.

## Deviation from the Phase 2B notes (read this)

The staged notes said to rely on GA4's history-change page views and keep `page_view_spa` diagnostic only. That cannot be made privacy-safe: GA4 would send the real URL (`/bookings/<id>`) with every page_view and every scroll/outbound event, and custom-JS variables to rewrite it are blocked by our CSP (no `unsafe-eval`). So **`page_view_spa` is now the single source of GA4 `page_view`**, and the GA4 settings below must be changed, otherwise every navigation counts twice.

## GTM configuration (container GTM-P8PMLQMK — do this in the GTM UI, then use Preview)

1. **Consent**: container Admin → Enable consent overview. For every tag set *Additional consent*: GA4 tags need `analytics_storage`; Clarity needs `analytics_storage`; any Ads tag needs `ad_storage` + `ad_user_data`.
2. **Variables** (Data Layer Variable, version 2): `DLV - page_location`, `DLV - page_path`, `DLV - page_title`, `DLV - page_sensitive`.
3. **Google tag** `G-94PTJWTMBP` (existing draft, trigger *Initialization – All Pages*): add configuration parameters `send_page_view = false`, `page_location = {{DLV - page_location}}`, `page_title = {{DLV - page_title}}`. Do **not** also paste a gtag.js snippet or install GTM-MNV6NKTQ.
4. **GA4 event tag** `GA4 - page_view`: event name `page_view`, trigger = *Custom Event* `page_view_spa`.
5. **GA4 admin** (property 569957647 → data stream → Enhanced measurement → gear): turn **OFF** "Page changes based on browser history events". (Scrolls / outbound clicks can stay on; they inherit the sanitised `page_location` via step 3.)
6. **Clarity** tag: official *Microsoft Clarity – Official* template, project `ztd2b4a3w3`, trigger = *Custom Event* `page_view_spa` with exception `{{DLV - page_sensitive}} equals true`. Keep project masking mode **Strict**. Do not use a Custom HTML tag (blocked by CSP, and it bypasses consent checks).
7. **Preview checks** (Tag Assistant on the preview build): before any click → no GTM request and no `collect` hits; after *Reject* → still none; after *Accept* → exactly one `page_view` per route, no query strings/ids in `dl`/`page_location`; *Cookie settings → Reject* → no further hits and `_ga*`/`_clck` cookies removed; Razorpay checkout opens normally; no CSP errors in console.
8. Publish with a version note, only after privacy sign-off.

Unverified assumptions to confirm in Preview: Clarity's `consent`/`consentv2` JS calls and its `blob:` worker (CSP includes `worker-src blob:`), and that its GTM template honours `analytics_storage`.

## Deploy

1. Privacy/legal sign-off on `docs/privacy_policy_amendments_DRAFT.md`; update the live privacy policy text.
2. **nginx CSP (authoritative in production; lives in the backend repo, not changed here).** In `quickqare-backend/deploy/nginx.quickqare.conf.example` (and the live droplet copy) replace the customer-site CSP with:
   `default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self'; form-action 'self'; script-src 'self' https://checkout.razorpay.com https://cdn.razorpay.com https://www.googletagmanager.com https://www.clarity.ms https://scripts.clarity.ms; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self' https://api.quickqare.in wss://api.quickqare.in https://*.razorpay.com https://*.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com https://*.clarity.ms https://c.bing.com; worker-src 'self' blob:; frame-src https://api.razorpay.com https://*.razorpay.com`
   then `nginx -t && systemctl reload nginx`. (`public/_headers` already carries the same policy for Netlify parity.) The built `<meta>` CSP and the header CSP intersect — both must allow the hosts.
3. Build with `VITE_ANALYTICS_ENABLED=true npm run build` and publish `dist/`.
4. Complete the GTM steps above, run Preview, then publish the container.

Order matters: code first (dormant), CSP second, GTM publish last. Shipping the build *without* the flag changes nothing for visitors.

## Rollback

* Instant, no redeploy of code: unpublish/roll back the GTM container version (nothing fires).
* Rebuild without `VITE_ANALYTICS_ENABLED` (banner, GTM loader and events all disappear).
* Full revert: `git revert` the Phase 2B commit; tag `pre-phase-2b` marks the pre-change commit (uncommitted work that existed before this change was left untouched and is not in the tag).
* Visitors' stored choice (`localStorage.qq_consent_v1`) is inert when the feature is off.

## Tests

`npm test` (vitest + jsdom): consent init/accept/reject/withdraw/persistence/invalid & expired storage/blocked storage/cross-tab; banner behaviour, reopen sync, Escape, focus, listener cleanup; event validation, PII rejection, server-side-only refusal, consent gating; page-view dedupe and sanitising; GTM loads only after consent and only the verified id; cookie clearing; masking attributes present on sensitive UI.
