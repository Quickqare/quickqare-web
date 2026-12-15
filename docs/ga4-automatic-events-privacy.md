# GA4 automatic events: privacy findings, fix and GTM changes (Phase 2D, P2D-08)

**Problem.** GA4 sends some events by itself (`user_engagement`, and a `page_view` if the stream's own page-view setting fires). They read the **raw browser URL, title and referrer**, not the sanitised `page_location` we pass on `page_view_spa`. A booking id, a query string or a title with a phone number could therefore reach Google even though our own events are clean.

## What was measured (real Chrome 159, real `gtag.js`, collect endpoints stubbed so nothing reached the live property)

| Test | Result |
|---|---|
| Raw `gtag.js`, page `/bookings/<24 hex>?phone=…`, sanitised `page_view` sent by us | `user_engagement` still sent `dl=…/bookings/65f1c0…?phone=(redacted)` and `dt` = raw document title. **Confirms P2D-08.** (Google redacts a few well-known query keys client-side; the booking id is not one of them.) |
| Same, with `page_location` etc. only as **config** parameters | `user_engagement` still raw. **Config parameters do not fix it.** |
| Same, with a global `gtag('set', {page_location, page_title, page_referrer})` before the events | `user_engagement` and the page view both carry the sanitised values; `dr` is the explicit empty string. **This is the fix.** |
| `page_referrer` not set at all | GA4 falls back to the **raw `document.referrer`** (could be an internal `/bookings/<id>?token=…` URL). Setting it to `""` removes the fallback. |
| `window['ga-disable-G-94PTJWTMBP'] = true` set before / after load | No hit of any kind leaves (including `user_engagement`). It takes effect immediately. This is Google's documented per-property opt-out. |

## What the site now does

1. **`set` before every page view** (`track.ts`): pushes `gtag('set', {page_location, page_title, page_referrer})` (as an `arguments` object, the only shape GTM accepts, same as the consent commands) immediately before each `page_view_spa`. Query strings, ids and PII are stripped; the referrer is `""` when there is none. Later automatic events carry these values.
2. **Sensitive routes are not measured** (`/cart`, `/bookings*`, `/profile`, `/complaints*`, `/referral`, `/delete-account`, `/register-professional`; case, percent-encoding and `//` variants included). Safe measurement of these routes cannot be guaranteed from the browser, so by default:
   * no `page_view_spa` and no `set` is pushed;
   * `window['ga-disable-G-94PTJWTMBP']` is switched **on before the URL changes** (it wraps `history.pushState/replaceState` and listens to `popstate`), so no automatic event can fire on the new route, and **off again** when the visitor returns to a measurable page;
   * a deep link to a sensitive route does **not even load GTM**; GTM loads on the first measurable page instead;
   * a sensitive page is never reported as the next page's referrer (an internal sensitive document.referrer is dropped too).
3. **Escape hatch.** `VITE_ANALYTICS_SENSITIVE_ROUTES=sanitised` (build-time) measures sensitive routes with the sanitised path only. Use it **only** after the Preview check below proves `user_engagement` is clean on the real container. Default is `block`.
4. **Withdrawal** switches the same `ga-disable` flag on synchronously (see `phase-2d-report.md`).

## Real-Chrome network results with the final build (analytics preview, stand-in for the GA4 tag, real gtag.js)

* `/terms?token=SECRET&phone=9876543210`, consent accepted late: `page_view` and `user_engagement` both `dl=…/terms` (no query), `dr=` (empty), `gcs=G101` (analytics only, all ad signals denied), `npa=1`. No `SECRET`/phone anywhere in any request.
* SPA to `/cart`, then `/bookings/65f1c0aabbccddeeff001122`, then page hidden: **zero** requests while on those routes; booking id appears in no request. Back on `/privacy-policy`: hits resume, `dr=…/terms`.
* Deep link `/bookings/<id>?token=SECRET` with consent already saved: **no** `gtm.js` request, no Google request, no cookies.
* No `doubleclick`, `ga-audiences`, `pagead` or other advertising request in any run (ad signals denied).

## Limits of this evidence (be honest in review)

The published GTM container is **empty** (`"tags":[]`, checked on `gtm.js?id=GTM-P8PMLQMK`); the GA4 tags exist only in the unpublished workspace. The browser runs therefore used a small stand-in for the two GTM tags (`config send_page_view=false` then `page_view` on each `page_view_spa`) in front of the **real** `gtag.js` (own command queue, as GTM gives it). They prove what the site pushes and how real `gtag.js` reacts. They do **not** prove GTM's handling of a pushed `set` command. That needs one Tag Assistant check on the real container (below). If it fails, the config-field fallback below covers it.

## GTM changes (for the browser session; do NOT publish without approval)

None are strictly required by the frontend fix. Recommended, as belt and braces for the case that GTM does not apply a pushed `set`:

1. Google tag `GA4 - Google tag - QuickQare Web`: under **Shared event settings** (fields set on every event, not only the config call) add `page_location = {{DLV - page_location}}`, `page_title = {{DLV - page_title}}`, `page_referrer = {{DLV - page_referrer}}`. The tag already fires once per `page_view_spa` (P2D-03 sequencing), so these refresh on every navigation. Note the Google tag must **not** fire before the first `page_view_spa` (the Initialization trigger stays removed), otherwise the first config would run with empty values and GA4 would use the raw URL.
2. Keep `send_page_view = false` on the Google tag. Loading `gtag.js` with no config at all makes it send an automatic raw `page_view` (observed), so the Google tag must always carry the config.
3. Keep both tags' **Additional consent: `analytics_storage`**.
4. Add **no** advertising features, no Google Ads / Floodlight tags, and leave GA4 "Google signals" off. In GA4 Admin → Data collection: keep "Page changes based on browser history events" **off** and "Outbound clicks" **off**.

### Tag Assistant check (this is the one thing that must be done on the real container)

1. Preview `https://<analytics build>`/terms?x=1 → accept analytics. In the GA4 hit details of **both** `page_view` and, after switching tabs, `user_engagement`: `dl` has no `?x=1`, `dr` is empty, `dt` is the sanitised title.
2. Navigate to `/cart` and `/bookings/<any id>`: **no** GA4 hit appears in Tag Assistant or the Network tab.
3. If `user_engagement` still shows a raw URL on a public page, apply change 1 above and repeat. If it still does, keep the default `block` policy and consider a GTM variable that rewrites `page_location` (untested against our CSP; Custom **HTML** tags are known to be blocked).

## Clarity (still paused)

`ga-disable` does not stop Clarity. When Clarity is later unpaused: keep the exception trigger (`page_sensitive` ≠ true) from `gtm-browser-session-instructions.md` §5, and **also** reload on entering a sensitive route (not implemented, because Clarity is paused and a reload per cart visit would cost every consenting visitor). Do not unpause Clarity before this is done.
