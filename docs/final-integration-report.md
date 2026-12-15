# QuickQare Phase 2B.3 — Final Integration Report

15 Dec 2026 · repo `web`, branch `phase-2b-analytics` · rollback tag `pre-phase-2b`

## 1. Outcome

The frontend, the GTM/GA4/Clarity workspace and the production CSP were reconciled. **Production analytics is still off**: the GTM container is unpublished, no nginx change was made, nothing was deployed, and the new work is uncommitted on the branch.

Reconciliation found **four defects that would have shipped**, now fixed in code, plus two GTM-side problems that the browser session must fix:

| # | Finding | Severity | Resolution |
|---|---|---|---|
| 1 | The GTM workspace maps `page_referrer`, but the frontend never sent it. GA4 would have fallen back to the raw `document.referrer`. | High | Frontend now sends a sanitised `page_referrer` (previous page, or an external site's origin only). |
| 2 | The Clarity tag in GTM is **Custom HTML**. The site CSP has no `'unsafe-inline'`; a Chrome test confirmed inline scripts are blocked. The tag could never run. | High | **GTM fix required**: replace with the official Clarity template. Do not add `'unsafe-inline'`. |
| 3 | The Google tag only sets `send_page_view=false`. Automatic events (scroll, outbound click) would carry the **real URL** including `/bookings/<id>`. | High | **GTM fix required**: set `page_location/page_title/page_referrer` on the Google tag; turn outbound clicks off. |
| 4 | After consent is withdrawn Clarity keeps sending cookieless data (Microsoft docs); there is no stop API. | High | Frontend reloads the tab on withdrawal so nothing can keep running. Recommend Clarity stays unpublished until a recording check passes. |
| 5 | Frontend used the deprecated `clarity("consent", false)`. | Medium | Now `consentv2` with both keys. |
| 6 | Masking attribute was `data-clarity-mask="True"`; Microsoft documents lowercase `"true"`. Rating and Cake modals (free text) were unmasked. | Medium | Lowercase everywhere; both modals masked. |
| 7 | `worker-src blob:` and `c.bing.com` had been added to the CSP without evidence. | Low | Removed: Clarity's engine has no Worker; no Bing request observed. |
| 8 | GTM was loaded on advertising-only consent, leaving the GA4 tag blocked at init with no trigger to recover. | Medium | GTM now loads only when **Analytics** is granted. |

## 2. Names match (page_view_spa, qq_consent_update, page_location, page_title, page_referrer)

| GTM expects | Frontend sends | Match |
|---|---|---|
| `page_view_spa` | `page_view_spa` | yes |
| `qq_consent_update` | `qq_consent_update` (after each consent update) | yes — but no tag needs it any more |
| `page_location`, `page_title` | same | yes |
| `page_referrer` | **was missing** | fixed |
| (new) `page_sensitive` | added | create `DLV - page_sensitive` |

**Stale values.** Every `page_view_spa` push carries all four page keys. A key with no value (e.g. first page has no referrer) is pushed as explicit `undefined`, which makes GTM clear it. GTM variables must have **no default value**. Tested: all keys present on every view; referrer chain `none → / → /category/ac → /bookings/:id`.

## 3. First page-view scenarios (all pass, unit-tested through the real tracker + banner + vendors; scenarios 1–9 and navigation also run in real Chrome)

| Scenario | Result |
|---|---|
| First visit, no consent | 0 views; GTM not requested; only the consent *default* in the data layer |
| Accept on first visit | exactly 1 view, for the current page; GTM requested once |
| Reject | 0 views, no GTM, ever |
| Advertising-only, then analytics | 0 views and no GTM until analytics; then exactly 1 |
| Returning visitor with saved analytics | 1 view per load; order verified: consent default → `gtm.js` start → `page_view_spa` |
| Browser refresh | 1 view per load, not 2 |
| SPA navigation | 1 view per route; referrer = previous page |
| Back / forward | 1 view per move, correct referrers, no duplicates |
| Withdraw then re-accept | withdraw reloads the page; after reload no GTM, no views; re-accept → exactly 1 view |
| Consent on the 3rd page | referrer chain still correct (recorded without consent, sent with it) |

No catch-up tag in GTM is needed or wanted: the frontend already re-sends once on consent, and deduplicates. **Google tag initialisation:** because GTM is only loaded once analytics is granted, the Google tag (Initialization – All Pages) always initialises with consent already granted. If analytics is withdrawn and re-granted without a reload (reload blocked), GTM's own consent update re-enables tags that require `analytics_storage`; verify in Preview (checklist step 11).

## 4. GA4 privacy review

Inventory of what the app puts in URLs: only `?service=` (public service id) on `/category/:slug` and `?bookingId=` on `/complaints/new`; booking ids in the path of `/bookings/:bookingId`. No names, phones, OTPs, tokens or addresses are in URLs; they live in modals/forms (not URLs) and in localStorage. All query strings are dropped and id-like path segments become `:id` before anything enters the data layer; titles are scrubbed; referrers are reduced.

| Automatic feature | Recommendation |
|---|---|
| Page changes on history events | OFF (done in GA4; the site sends the page view itself) |
| Site search, form interactions, video | OFF (already) |
| **Outbound clicks** | **OFF** — `link_url` can include query strings (banners, WhatsApp, social links are admin-configured) and cannot be sanitised by the site |
| Scrolls | May stay ON **only after** the Google tag carries the sanitised `page_location` (GTM fix 3) |
| Google signals / user-provided data | OFF (unchanged). `ad_personalization` is hard-coded `denied` |
| URL query redaction (15 keys) | keep as defence in depth; covers `bookingId` |

## 5. Microsoft Clarity — what the official docs say and what we do

Verified on learn.microsoft.com (pages dated up to 14 Dec 2026):

* `window.clarity('consentv2', { ad_Storage: "granted|denied", analytics_Storage: "granted|denied" })` — both keys required, capital **S**. The older `clarity('consent', …)` is slated for deprecation.
* After denial Clarity **deletes its cookie and ends the session but keeps running in no-consent mode and still sends cookieless `/collect` data**. A reload is not documented, and there is **no documented stop/pause API**.
* Clarity honours Google Consent Mode, but "Consent Mode" must be enabled in the Clarity project settings. The settings page inspected earlier showed no such toggle, so we do **not** depend on it.
* Masking attribute: `data-clarity-mask="true"` (lowercase), applies to descendants; `data-clarity-unmask="true"` is the inverse. Input fields are always masked. Changes take up to an hour and are not retroactive.
* **Not found in the docs:** any CSP allow-list, any worker/`blob:` requirement.

**Who owns consent updates: the frontend.** The GTM tag only loads Clarity (official template, gated on `analytics_storage`). `syncClarity()` calls `consentv2` on every change if `window.clarity` exists; otherwise Clarity simply starts after consent, which is when GTM loads it.

**Withdrawal.** Because Clarity cannot be stopped, the tab reloads ~150 ms after a local withdrawal; GTM is not loaded afterwards, so no Clarity request can occur. Withdrawal in another tab reloads at the next navigation (never mid-payment). Verified in Chrome: after Reject the page reloaded, `window.clarity` was undefined, no GTM request, cookies `_ga/_clck/_uetvid` removed.

**Recommendation: do not publish the Clarity tag yet.** Masking is not treated as proof. Run the synthetic-data recording check in `gtm-browser-session-instructions.md` §8 (login, pincode, cart, bookings, profile, registration, deletion) and publish Clarity only if nothing is readable. GA4 can go first without it. Once Clarity has started on a public page it keeps recording through later in-app navigation (no stop API), so protection of sensitive screens rests on Strict mode + `data-clarity-mask` + that recording check.

## 6. Content Security Policy

**What production enforces** (live headers read 15 Dec 2026): both an nginx header and the `<meta>` in the live `index.html`; the browser applies the intersection. The live header is *older* than `quickqare-backend/deploy/nginx.quickqare.conf.example` (still has `control.msg91.com`, lacks `cdn.razorpay.com`). Full comparison, the exact diff and validation steps: `nginx-csp-change.md`.

**Controlled Chrome experiment** (real network, synthetic IDs only — fake GA4 id `G-QQTEST0000`, fake Clarity project; the real properties received nothing):

| Policy | Result |
|---|---|
| Current production CSP | gtag.js and Clarity loader **blocked**; inline script blocked |
| Candidate (below), no worker-src | gtag.js, Clarity loader and GA4 collect (`www.google-analytics.com`, fetch) **allowed**; only the inline-script injection blocked |

**Minimum additions** — `script-src`: `https://www.googletagmanager.com https://www.clarity.ms https://scripts.clarity.ms`; `connect-src`: `https://*.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com https://*.clarity.ms`. Nothing in `default-src`, no `blob:`/`worker-src` (the 74 KB Clarity engine has no Worker/`createObjectURL`), no `'unsafe-inline'`. Clarity's own loader for project `ztd2b4a3w3` names `scripts.clarity.ms/0.8.78/clarity.js`, `o.clarity.ms/collect`, `c.clarity.ms/c.gif` (covered by `img-src https:`). `analytics.google.com` and the `region1.` host come from Google's guidance and were not seen in the test. **Not verified live:** the real Clarity engine running (would have needed the production project id); re-check in Preview.

**Not applied.** Production nginx and the backend repo were not touched. `vite.config.ts` and `public/_headers` were updated (the built `<meta>` gains the hosts only for the analytics build).

## 7. Test environment

```
npm run build:analytics      # dist-analytics/ (git-ignored)
npm run preview:analytics    # http://127.0.0.1:4173
```
Verified serving (HTTP 200, analytics CSP present), then stopped. `/api` proxies to `VITE_API_TARGET` (default `http://localhost:4000`). Production analytics stays disabled (default build tested: no banner, no hosts in CSP). Real analytics requests in this work: only the synthetic CSP experiment above.

## 8. Regression

| Check | Result |
|---|---|
| `npx tsc` | pass |
| `npm test` | **128 / 128 pass** in 6 files (was 104; +24: referrer chain, stale keys, consentv2, withdrawal reload, advertising-only GTM, 12 scenario tests, extra masking) |
| `npm run build` | pass |
| `npm run build:analytics` | pass |
| Lint | **not run** — ESLint is not installed in this repo and `package.json` has no lint script |
| Real Chrome (analytics build) | pass: no pre-consent requests; accept/reject/withdraw/re-accept; SPA + back/forward + refresh; no CSP console errors; masking attribute present; sanitised locations contain no id/query |
| Existing auth / booking / checkout | not clicked through end-to-end (no backend in this session). Changes there are one attribute on modal roots and a wrapper div (`display: contents`) around gated routes; modals still render and the banner sits below them (`z-45` vs `z-50`). Do the Razorpay-sheet check (checklist step 14) in Preview. |
| Mobile | 375 px: buttons 44 px, stacked; manage panel scrolls (`max-h-85vh`) |

## 9. Required GTM corrections (for the browser session)

1. Create `DLV - page_sensitive`; ensure all four DLVs have **no default value**.
2. Google tag: add parameters `page_location`, `page_title`, `page_referrer` from the DLVs (keep `send_page_view=false`, consent `analytics_storage`).
3. **Replace the Clarity Custom HTML tag with the official Clarity template**; no consent code in GTM; keep it paused.
4. `CE - qq_consent_update` is unused; do not attach any tag to it.
5. GA4: outbound clicks OFF.

Full step-by-step instructions and the 14-step verification checklist: `gtm-browser-session-instructions.md` (appended below).

## 10. Privacy approval still required

Owner/legal sign-off on `privacy_policy_amendments_DRAFT.md` (now mentions the Microsoft `_uet*` cookies Clarity may set and the reload on withdrawal) and publishing the amended policy; grievance contact details; confirm the 180-day consent lifetime; decide whether advertising consent should exist at all while no ad tags are configured.

## 11. Deployment and rollback

See `analytics-phase-2b.md`. Order: policy → nginx CSP (analytics still off) → dormant frontend deploy → GTM corrections + Preview + Clarity recording check → publish GTM (GA4 first) → enable the flag. Rollback: unpublish GTM; rebuild without the flag; `git revert`; restore the previous nginx header line; tag `pre-phase-2b`.

## 12. Files changed in 2B.3

Modified: `src/analytics/track.ts`, `vendors.ts`, `AnalyticsRouteTracker.tsx`, `src/consent/consent.ts`, `vite.config.ts`, `public/_headers`, `package.json`, `.gitignore`, `src/App.tsx`, `LoginModal.tsx`, `BookingModal.tsx`, `RatingModal.tsx`, `CakeCustomizerModal.tsx`, `HomePage.tsx` (mask attribute only), tests (`track`, `vendors`, `sanitize`, `ConsentBanner`), `docs/analytics-phase-2b.md`, `docs/privacy_policy_amendments_DRAFT.md`.
New: `src/analytics/pageview-scenarios.test.tsx`, `docs/gtm-browser-session-instructions.md`, `docs/nginx-csp-change.md`, `docs/final-integration-report.md`.
Diff vs the previous commit: 20 files modified (+305 / −60 before the new files), 4 new files. Unrelated work (cancel reasons etc.) was already committed by the owner and was not touched.

## 12a. Addendum — GTM Preview findings (15 Dec 2026)

Preview connected to the local analytics build: container `GTM-P8PMLQMK`, `G-94PTJWTMBP`, GA4 page_view tag once, Clarity paused. Three connect-src violations:
* `analytics.google.com/g/collect` — **our bug**: `*.analytics.google.com` does not match the bare host (confirmed in Chrome). Fixed by adding the bare host.
* `www.google.com/g/collect` — in Google's own GA4-only CSP list; the single host is now allowed.
* `stats.g.doubleclick.net/g/collect` — advertising endpoint; **deliberately not allowed**. Probable cause: GA4 is linked to Google Ads and "Accept all" grants `ad_storage`/`ad_user_data` (personalisation stays denied). Inference only; test plan in the browser instructions §9a.
* "Google tag fired twice": cause cannot be determined from the repo (one `gtm.js` per page verified); diagnosis and fix steps in §2a.
Changes: `vite.config.ts`, `public/_headers`, `docs/nginx-csp-change.md` (includes the sed for the droplet snippet), browser instructions. Tests 128/128, tsc and both builds pass.

## 13. Limits and unverified

* GTM itself (the real container, Preview, Tag Assistant, GA4 DebugView) has **not** been run — it needs the owner's logged-in browser session.
* Clarity runtime behaviour was taken from Microsoft's docs plus static analysis of the real loader/engine files, not from a live recording.
* GTM's behaviour when consent is re-granted without a reload is documented-behaviour only (checklist step 11 verifies it).
* The Microsoft docs contain internal inconsistencies (a `consent, false` example on the consentv2 page; a malformed listener example); the implementation follows the syntax table, not those examples.
* Tag Assistant on a localhost build may need extra CSP origins for its own overlay; if so, widen only the local test build, never production.
