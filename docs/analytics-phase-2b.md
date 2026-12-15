# Analytics & consent — Phase 2B (frontend)

Status: **built and tested locally, OFF by default, not deployed.** Phase 2B.3 reconciled it with the configured GTM/GA4/Clarity workspace (see `final-integration-report.md`).

Three independent locks must all be opened before anything is measured:

1. Build flag: `VITE_ANALYTICS_ENABLED=true` (or `npm run build:analytics`). Unset ⇒ no banner, no GTM, no events, no footer link, CSP unchanged.
2. Visitor consent: nothing loads or is pushed until they accept **Analytics**.
3. GTM container `GTM-P8PMLQMK` published (currently an unpublished draft, so it serves nothing).

## How it works

| Piece | File | Behaviour |
|---|---|---|
| Consent state | `src/consent/consent.ts` | Consent Mode v2: all four signals `denied` by default. Versioned, expires (180 days, `VITE_CONSENT_MAX_AGE_DAYS`), validated on read, cross-tab sync, memory-only if localStorage is blocked. `ad_personalization` is **always** denied. Subscribers learn whether a change was `local` or `remote` (other tab). |
| Banner | `src/consent/ConsentBanner.tsx` | Accept analytics / Reject non-essential / Manage → Save (analytics is the only optional choice since Phase 2D; ad signals are locked off). Non-modal, `z-[45]` (below login/booking at `z-50`), 44px targets, stacks on mobile, Escape closes a re-opened panel, focus managed. Footer **Cookie settings** re-opens it. |
| Vendors | `src/analytics/vendors.ts` | GTM requested **only after Analytics is granted** (advertising-only never loads it — no ad tags exist, and a GA4 tag blocked at init would have nothing to re-trigger it). Only `GTM-P8PMLQMK` can load. Clarity consent updates use `consentv2` and are owned here, not by GTM. |
| Withdrawal | `vendors.ts` | Clears `_ga*`, `_gid`, `_gcl_*`, `_clck/_clsk`, `_uet*` and **reloads this tab** ~150 ms later, because Clarity keeps sending cookieless data until the page is reloaded and has no documented stop API. A withdrawal in *another* tab reloads at this tab's next navigation (never mid-checkout). Cart and location are in localStorage, so nothing is lost. |
| Event gateway | `src/analytics/track.ts` | Per-event **allow-list**; unknown events/params, bad types/lengths/formats, nesting, PII-looking text ⇒ whole event rejected. Params can never override `event`. `purchase`, `refund`, `booking_completed`, `booking_cancelled` refused in the browser. Pushes only with analytics consent. |
| Page views | `track.ts` `trackPageView` + `AnalyticsRouteTracker.tsx` | One `page_view_spa` per route (first load, links, back/forward). Runs on every route even without consent so the **referrer chain** stays right; only *sends* with consent; re-sends once when consent is granted mid-session. Every push carries `page_location`, `page_title`, `page_referrer`, `page_sensitive`; a missing referrer is sent as explicit `undefined` so GTM clears it (no stale values). |
| Sanitising | `sanitize.ts` | Query/hash stripped; id-like segments → `:id`; phones/emails scrubbed from titles; external referrers reduced to their **origin**. |
| Sensitive UI | `data-clarity-mask="true"` | Login, Booking, pincode/location, Rating and Cake modals; every login-gated route; `/delete-account`; `/register-professional`. `page_sensitive` flag drives GTM exclusions. |

Only `page_view_spa` is wired to the app; the other client events are validated and ready for Phase 11.

## Event contract

See section 0 of `gtm-browser-session-instructions.md` (authoritative, self-contained).

## Test environments

```
npm test                      # 128 vitest tests
npm run build:analytics       # analytics-enabled build → dist-analytics/ (git-ignored; dist/ untouched)
npm run preview:analytics     # http://127.0.0.1:4173 (needs an API: VITE_API_TARGET, default http://localhost:4000)
```
Use GTM Preview/Tag Assistant against that URL. Synthetic data only; no bookings or payments.

## Deploy order (nothing below has been done)

1. Privacy/legal approval of `privacy_policy_amendments_DRAFT.md`; publish the amended policy text.
2. Owner approves the nginx CSP change in `nginx-csp-change.md`; apply and validate it (analytics still off, so nothing new is requested).
3. Merge the branch; deploy a **default build** first (dormant). Optionally deploy `VITE_ANALYTICS_ENABLED=true` only after step 4.
4. Apply the GTM corrections (browser instructions), run Preview + the 14-step checklist on the test build, pass the Clarity recording check.
5. Publish the GTM version with notes (GA4 first; **Clarity tag stays paused** until its recording check passes), then build with `VITE_ANALYTICS_ENABLED=true` and deploy.

## Rollback

* Instant: unpublish/roll back the GTM container version (nothing fires).
* Rebuild without the flag (banner, loader and events disappear).
* Full revert: `git revert` the Phase 2B commits; tag `pre-phase-2b` marks the commit before this work. (Uncommitted work that existed before was committed by the owner alongside Phase 2B in `49b34b1`.)
* A visitor's stored choice (`localStorage.qq_consent_v1`) is inert when the feature is off.
* CSP: restore the previous nginx header line (kept in `nginx-csp-change.md`).
