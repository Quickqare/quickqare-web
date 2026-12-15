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
| connect-src | `https://*.analytics.google.com` | GA4 collect fallback host | Google guidance (not observed in test) |
| connect-src | `https://*.clarity.ms` | Clarity upload `https://o.clarity.ms/collect` | Named in the project's loader |
| img-src | nothing | already `https:`; covers Clarity's `c.clarity.ms/c.gif` and GA pixels | — |

**Deliberately NOT added**
* `blob:` / `worker-src`: the Clarity engine (v0.8.78, 74 KB) contains no `Worker` or `createObjectURL`; its only `blob:` mentions are string tests on image URLs. No violation occurred without it. (Static analysis + browser test with a fake project; re-check in GTM Preview because Clarity versions change.)
* `'unsafe-inline'` in script-src: would make Custom HTML tags work but removes the main XSS protection. Use template tags instead.
* `https://c.bing.com`, `bat.bing.com`, doubleclick, googleadservices: not requested by anything configured.
* Anything in `default-src`.

## Exact diff for the live nginx header (customer web server block)

```diff
-script-src 'self' https://checkout.razorpay.com;
+script-src 'self' https://checkout.razorpay.com https://www.googletagmanager.com https://www.clarity.ms https://scripts.clarity.ms;
@@
-connect-src 'self' https://api.quickqare.in wss://api.quickqare.in https://control.msg91.com https://*.razorpay.com;
+connect-src 'self' https://api.quickqare.in wss://api.quickqare.in https://control.msg91.com https://*.razorpay.com https://*.googletagmanager.com https://*.google-analytics.com https://*.analytics.google.com https://*.clarity.ms;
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
