# Phase 2D — frontend fixes for the Integration Test Register (16 Dec 2026)

Branch `phase-2b-analytics`, all changes **uncommitted** on top of `a590e47` (rollback points `pre-phase-2b` and every earlier commit are untouched). Nothing deployed, GTM not published, production nginx not touched, Clarity still paused, backend payment code not modified.

## Register findings → what was done

| ID | Finding | Resolution | Evidence |
|---|---|---|---|
| P2D-08 | `user_engagement` sends the raw URL | Global `gtag('set')` of sanitised location/title/referrer before every page view; **sensitive routes are not measured at all** (GA switched off before navigation); GTM never loads on a sensitive deep link. Details and the one GTM check still owed: `ga4-automatic-events-privacy.md` | real Chrome + real gtag.js; unit tests |
| P2D-13 | Late-consent page view is its own referrer | A page can never be its own referrer (also when Chrome reports the page as its referrer after a reload); legitimate internal and external (origin-only) referrers kept; an internal *sensitive* referrer is dropped | 8 new tests in `track.test.ts` |
| P2D-12 | Razorpay loads on every page and sets its cookie before consent | `checkout.js` removed from `index.html`; injected by `src/payments/razorpay.ts` only when Pay is pressed (booking checkout and estimate payment). Payment logic unchanged | real Chrome; 7 loader tests |
| P2D-09 | Ad signals granted on "Accept all" | `ad_storage`, `ad_user_data`, `ad_personalization` locked to denied (`ADVERTISING_AVAILABLE = false`), advertising checkbox removed, button renamed "Accept analytics", copy says no advertising cookies; an older saved choice with `advertising:true` is honoured for analytics only | consent + banner tests; Chrome `gcs=G101` |
| P2D-07 | Cross-tab withdrawal untested | Withdrawal in any tab switches GA off **synchronously** in every tab, clears cookies, then reloads the tab as soon as no booking form/payment is open | real Chrome, two tabs |
| P2D-14 | `.quickqare.in` cookie cleanup unverified | Cleanup covers host-only, the host, and every parent domain; allow-list narrowed to Google/Clarity first-party names; startup sweep when there is no consent | real Chrome on a simulated `.quickqare.test` registrable domain |

## Modified files

Code: `index.html` (Razorpay tag removed), `src/payments/razorpay.ts` (new), `src/analytics/activity.ts` (new, "do not interrupt" registry), `src/analytics/{config,sensitive,track,vendors,AnalyticsRouteTracker}.ts(x)`, `src/consent/{consent.ts,ConsentBanner.tsx}`, `src/components/BookingModal.tsx`, `src/pages/BookingStatusPage.tsx`, `vite.config.ts` (comment only).
Tests: `src/payments/razorpay.test.ts` (new), `src/analytics/{track,vendors,pageview-scenarios}.test.*`, `src/consent/{consent.test.ts,ConsentBanner.test.tsx}`.
Docs: `ga4-automatic-events-privacy.md` (new), `phase-2d-report.md` (new), `privacy_policy_amendments_DRAFT.md` (rewritten), `nginx-csp-change.md` (Phase 2D section), `gtm-browser-session-instructions.md` (addendum), `analytics-phase-2b.md` (banner label).

Behaviour to know about: the booking form (`BookingModal`) and an estimate payment register as "critical" so a withdrawal in another tab never reloads them; BookingModal now loads Razorpay **before** creating the booking (same ordering as the old "script missing" guard), so a blocked script still creates no booking and no order.

## Test results

* `npm test`: **174 / 174 pass**, 7 files (was 128 in 6; +46 covering the referrer fix, the gtag set, the sensitive-route policy, the GA gate, cross-tab withdrawal, cookie cleanup, the Razorpay loader and the locked ad signals).
* `tsc` clean; `npm run build` and `npm run build:analytics` both succeed; neither build's `index.html` contains the Razorpay script tag.
* Analytics preview still running at `http://127.0.0.1:4173` (same process as before, serving the rebuilt `dist-analytics`).
* Real Chrome 159 (puppeteer-core, headless, request interception; all Google collect endpoints and `/api` stubbed, **no real booking, no payment, nothing sent to the live GA4 property**):
  * First visit with query string: 0 third-party requests, 0 Razorpay requests/iframes, 0 cookies, banner shown.
  * Late accept on `/terms?token=SECRET&phone=9876543210`: `page_view` + `user_engagement` have `dl=…/terms`, `dr=""`, `gcs=G101`; secret/phone in no request; `_ga`, `_ga_94PTJWTMBP` set.
  * `/cart`, `/bookings/<id>`: 0 requests; resume on a public page with the correct referrer. Deep link to `/bookings/<id>?token=…` with saved consent: no `gtm.js`, no Google request, no cookie.
  * Cross-tab: withdrawal in tab 2 → tab 1 `ga-disable` true ~60 ms later, idle tab reloaded within 1.5 s, GTM gone, cookies gone, 0 further hits. With the booking modal open in tab 1: not reloaded, still open; reloads right after the modal is closed.
  * Payment (stubbed API): before Pay: 0 Razorpay requests/cookies. Script blocked → message shown, `booking/create` and `payment/order` **not** called. Unblocked → `checkout.js` + `api.razorpay.com` iframe + `rzp_unified_session_id` appear only now, one booking + one order created. Fake-checkout runs: success → one `payment/verify` → `/bookings/<id>`; verify 500 → "Payment verification failed"; dismiss → "Payment was cancelled". The real Razorpay sheet was opened with a fake key and not paid.
  * Cookies on `.quickqare.test`: `_ga`, `_ga_*`, `_gid`, `_gcl_au`, `_clck`, `_gat_*` (domain-level) and host-only `_ga`/`_clsk` removed on withdrawal and by the no-consent startup sweep; the planted stand-ins for essential cookies (`qq_session` and `qq_refresh` HttpOnly, `qq_csrf`, `rzp_device_id`; these are test names, not the real auth cookie names) were untouched.

**Not verified here:** the real GTM container (its published version is empty; a stand-in for the two GA4 tags was used in front of the real `gtag.js`), a real Razorpay payment/cancel inside Razorpay's own sheet, GA4 DebugView (P2D-06 stays open), and anything on `quickqare.in`.

## GTM changes needed
See `ga4-automatic-events-privacy.md` ("GTM changes" and "Tag Assistant check"): recommended Shared-event-settings fields on the Google tag; keep `send_page_view=false`, Initialization trigger removed, consent `analytics_storage`; Clarity stays unpublished. **Do not publish without approval.**

## CSP
No new origin needed; see the Phase 2D section of `nginx-csp-change.md`. The two insertions listed there remain the whole change and are **not applied**.

## Privacy policy
`privacy_policy_amendments_DRAFT.md` rewritten (no advertising wording; sensitive pages excluded; Razorpay loads only at payment; withdrawal behaviour; Clarity paragraph optional). Still needs owner/legal approval and the grievance-officer details.

## Production verification checklist (cannot be tested locally)

Do in a private window on the real site after the approved deploy order (nginx CSP, then frontend, then GTM publish):

1. **Headers/CSP**: `curl -sI https://quickqare.in/` shows the new CSP; console has no "Refused to…" on first load (analytics off).
2. **First visit, no choice**: DevTools → Network: no `googletagmanager`, no `razorpay`, no `google-analytics`; Application → Cookies: nothing but essentials (no `_ga*`, no `rzp_*`).
3. **Razorpay**: browse three pages: still no Razorpay request. Start a real checkout up to the payment sheet only (do not pay): `checkout.js` loads then, sheet opens, no CSP error; close it → "Payment was cancelled"; an ad blocker on → the "Couldn't load the payment window" message and **no** new booking in admin.
4. **Accept analytics** on `/terms?x=1&token=abc`: one `gtm.js`; Tag Assistant/Network `collect` hits for `page_view` and, after switching tab, `user_engagement`: `dl` without `?…`, empty `dr`, `gcs=G101`, no `ads/ga-audiences`, no `doubleclick`.
5. **Sensitive routes** (log in, open `/cart`, a booking detail, `/profile`): no `collect` request while there; return to `/` and hits resume. Deep-link a booking URL in a new tab: no `gtm.js`.
6. **Domain-level cookies** (the register's P2D-14): after step 4 look at Application → Cookies: note the domain of `_ga` and `_ga_94PTJWTMBP` (expected `.quickqare.in`). Withdraw: both disappear, auth/session cookies remain, you are still logged in after the reload. Also try from `https://www.quickqare.in` if it serves the site.
7. **Cross-tab on prod**: two tabs consented; withdraw in one; the other stops sending (Network) within a second and reloads when idle; with a booking form open in it, it does not reload.
8. **Advertising**: `gcs` is never `G111`/`G110`; no `google.co.in/ads/…` request after "Accept analytics".
9. **GA4 DebugView / Realtime**: a page view appears with the sanitised path; no `/bookings/<id>` ever appears in Reports → Pages and screens; confirm "Page changes based on browser history events" and "Outbound clicks" are off (otherwise duplicate page views / raw URLs).
10. **Rollback**: unpublish the GTM version (or set `VITE_ANALYTICS_ENABLED=false` and redeploy) — the frontend is then inert and cookies are swept on next load.
