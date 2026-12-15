# Production nginx CSP change (needs owner approval — NOT applied)

Nothing here has been applied. Production nginx was not touched and `quickqare-backend/` was not modified.

## What production actually enforces today (read from the live site, 15 Dec 2026)

Two policies apply together and the browser enforces the **intersection**:

1. **Header** (nginx, `curl -I https://quickqare.in/`):
```
default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self'; form-action 'self'; script-src 'self' https://checkout.razorpay.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self' https://api.quickqare.in wss://api.quickqare.in https://control.msg91.com https://*.razorpay.com; frame-src https://api.razorpay.com https://*.razorpay.com
```
2. **`<meta>`** inside the live `index.html` (an older build than this repo): `script-src 'self' https://checkout.razorpay.com https://*.razorpay.com; … connect-src 'self' https://checkout.razorpay.com https://*.razorpay.com https://api.quickqare.in wss://api.quickqare.in; …`

`www.quickqare.in` returns the same headers.

## Where the sources disagree (drift)

| Source | script-src | connect-src |
|---|---|---|
| **Live header (enforced)** | `'self' checkout.razorpay.com` | `… control.msg91.com *.razorpay.com` |
| Live `<meta>` (enforced, old build) | `'self' checkout.razorpay.com *.razorpay.com` | `… *.razorpay.com api…` |
| `quickqare-backend/deploy/nginx.quickqare.conf.example` line 125 | `'self' checkout.razorpay.com cdn.razorpay.com` | `'self' api… wss://api… *.razorpay.com` (no msg91) |
| This repo's `public/_headers` (Netlify only, inert on the droplet) | same as the example + analytics hosts | same + analytics hosts |
| This repo's built `<meta>` (`npm run build`) | `'self' razorpay` | api + razorpay |
| This repo's built `<meta>` (`npm run build:analytics`) | + 3 analytics hosts | + 4 analytics hosts |

The live header is older than the repo example (it still lists `control.msg91.com`, lacks `cdn.razorpay.com`). That drift is **not** part of this change; decide separately whether to sync it. The change below is deliberately minimal: it only adds analytics origins to the *live* line.

## Minimum additional origins (and the evidence)

| Directive | Add | Why | Evidence |
|---|---|---|---|
| script-src | `https://www.googletagmanager.com` | gtm.js, gtag.js | Chrome test: blocked without it, loads with it |
| script-src | `https://www.clarity.ms` | Clarity loader `/tag/<id>` | Same test; loader file read from the project's own tag URL |
| script-src | `https://scripts.clarity.ms` | Clarity engine `/0.8.78/clarity.js` | Named in the project's loader |
| connect-src | `https://*.googletagmanager.com` | GTM/gtag config fetches | Google CSP guidance |
| connect-src | `https://*.google-analytics.com` | GA4 `/g/collect` (observed: `www.google-analytics.com` via fetch; `region1.` per Google) | Chrome test + Google guidance |
| connect-src | `https://*.analytics.google.com` | regional GA4 hosts (e.g. `region1.`) | Google guidance |
| connect-src | `https://analytics.google.com` | GA4 posts to `analytics.google.com/g/collect`. **`*.analytics.google.com` does not match this bare host** (Chrome test: wildcard-only blocks it, adding the bare host allows it) | Tag Assistant violation + Chrome test |
| connect-src | `https://www.google.com` | GA4 posts to `www.google.com/g/collect`. Google's own CSP list for "Google Analytics without any Ads features" includes `*.google.com` in connect-src; we allow only this one host | Tag Assistant violation + Google CSP guide |
| connect-src | `https://*.clarity.ms` | Clarity upload `https://o.clarity.ms/collect` | Named in the project's loader |
| img-src | nothing | already `https:`; covers Clarity's `c.clarity.ms/c.gif` and GA pixels | — |

**Deliberately NOT added (advertising endpoints)**
* `https://stats.g.doubleclick.net` / `*.g.doubleclick.net`, `pagead2.googlesyndication.com`, `googleadservices.com`, `googleads.g.doubleclick.net`: Google lists these only in its **"with Ads features"** variant ("endpoints specifically required for advertising features used by Google Ads-linked properties") and for Ads conversion/remarketing tags. This site has no Ads tags. Leaving them blocked costs nothing for GA4 reporting (a console CSP notice for `stats.g.doubleclick.net/g/collect` is expected and harmless). Only revisit if Google Ads conversions are ever configured.
* `www.google.<ccTLD>` (e.g. `www.google.co.in`): Google says each country domain must be listed individually. Not added pre-emptively; if Preview from an Indian IP shows a violation for one, report the exact host and decide then.
* `blob:` / `worker-src`: the Clarity engine (v0.8.78, 74 KB) contains no `Worker` or `createObjectURL`; its only `blob:` mentions are string tests on image URLs. No violation occurred without it. (Static analysis + browser test with a fake project; re-check in GTM Preview because Clarity versions change.)
* `'unsafe-inline'` in script-src: would make Custom HTML tags work but removes the main XSS protection. Use template tags instead.
* `https://c.bing.com`, `bat.bing.com`, doubleclick, googleadservices: not requested by anything configured.
* Anything in `default-src`.

## Why those three violations appeared (GTM Preview, 15 Dec 2026)

| Blocked request | Cause | Decision |
|---|---|---|
| `analytics.google.com/g/collect` | **Our bug**: the policy had `*.analytics.google.com`, which does not match the bare host | Fixed: bare host added |
| `www.google.com/g/collect` | GA4 request; host is in Google's GA4-only CSP list | Allowed (single host) |
| `stats.g.doubleclick.net/g/collect` | Advertising-feature endpoint (see below) | **Left blocked** |

**Why advertising endpoints are requested although personalisation is off.** Google's docs do not describe these three endpoints individually, so this is an inference to confirm in Preview, not a documented fact: (1) GA4 property `569957647` is **linked to Google Ads** (done in Phase 2), and (2) "Accept all" grants `ad_storage` and `ad_user_data`. `ad_personalization` (the only signal for personalised ads) is always denied, but the other two let the Google tag send the Ads-linked/audience hits. Test: in Preview choose **Analytics only** (Cookie settings → Manage → tick Analytics only). If the `doubleclick`/`google.com` violations disappear, the cause is the Advertising choice + Ads link. Options (owner decision, none applied): keep the toggle (hits stay blocked by CSP), or stop granting `ad_storage`/`ad_user_data` until Ads tags exist, or unlink Google Ads from GA4.

## Already applied on the droplet? Second change (sed, for the snippet you already edited)

The first change added `googletagmanager/clarity/google-analytics/*.analytics.google.com`. Add the two bare hosts:
```bash
F=/etc/nginx/snippets/quickqare-security-headers.conf
sudo cp $F $F.bak2-$(date +%F)
sudo sed -i "s#https://\*\.analytics\.google\.com https://\*\.clarity\.ms; frame-src#https://*.analytics.google.com https://analytics.google.com https://www.google.com https://*.clarity.ms; frame-src#" $F
sudo grep -c "https://analytics.google.com https://www.google.com" $F    # must print 1
sudo nginx -t && sudo systemctl reload nginx
curl -sI https://quickqare.in/ | grep -i content-security-policy
```
Not applied by me; needs your go-ahead on the droplet. Rollback: copy the `.bak2-…` file back, `nginx -t`, reload.

## Exact diff for the live nginx header (customer web server block)

```diff
-script-src 'self' https://checkout.razorpay.com;
+script-src 'self' https://checkout.razorpay.com https://www.googletagmanager.com https://www.clarity.ms https://scripts.clarity.ms;
@@
-connect-src 'self' https://api.quickqare.in wss://api.quickqare.in https://control.msg91.com https://*.razorpay.com;
+connect-src 'self' https://api.quickqare.in wss://api.quickqare.in https://control.msg91.com https://*.razorpay.com https://*.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com https://analytics.google.com https://www.google.com https://*.clarity.ms;
```
Mirror the same two insertions into `quickqare-backend/deploy/nginx.quickqare.conf.example` (line 125) when you approve, so the example stays the source of truth.

## Validation (on the droplet, after editing, before reload)

```
sudo nginx -t
sudo systemctl reload nginx
curl -sI https://quickqare.in/ | grep -i content-security-policy     # shows the new header
curl -sI https://www.quickqare.in/ | grep -i content-security-policy
```
Then open the site in a private window: console must show no "Refused to…" lines on first load (analytics is off, so nothing new is requested). Do this **before** the analytics-enabled frontend build is deployed and before the GTM container is published.

## Rollback
Restore the previous `add_header Content-Security-Policy …` line, `nginx -t && systemctl reload nginx`. Keep a copy of the current line first (it is in this file).

## Phase 2D update (16 Dec 2026) — what changed for the CSP: nothing needs adding

Nothing was applied to production; the two insertions above remain the **complete** analytics change.

* **Razorpay** is now injected on demand instead of from `index.html`. The same origins are needed and no new one: `script-src https://checkout.razorpay.com` (the dynamically added `<script>` is governed by it exactly like the old tag), `frame-src https://api.razorpay.com https://*.razorpay.com`, `connect-src https://*.razorpay.com`. Observed during a real checkout open (Chrome 159): `checkout.razorpay.com` (script), `api.razorpay.com` (iframe), `lumberjack.razorpay.com` (telemetry, covered by `*.razorpay.com`) and `checkout-static-next.razorpay.com` (loaded inside Razorpay's own iframe, not governed by our CSP). Keep every Razorpay entry; removing any would break payment. After the change they are contacted only when a payment starts, not on page load.
* **Advertising signals are locked off** (`ad_storage`, `ad_user_data`, `ad_personalization` always denied). With them denied, the only Google requests seen were `www.googletagmanager.com` (gtm.js, gtag.js) and `www.google-analytics.com/g/collect`. No `doubleclick`, `ga-audiences`, `pagead` or `googleadservices` request appeared, so the doubleclick/ads hosts stay **excluded**. `www.google.com`, `analytics.google.com` and the `*.google-analytics.com` wildcards remain in the recommended list because earlier Preview runs (P2D-02) saw GA4 use `analytics.google.com/g/collect`; do not tighten them until a Preview run on the real container shows they are unused.
* **Tag Assistant badge assets** (`googletagmanager.com/debug/badge.css`, `fonts.googleapis.com`) are preview-only (P2D-11); do not allow them in production.
* The repo files `public/_headers` and the `vite.config.ts` meta policy are unchanged by Phase 2D.
