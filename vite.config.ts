import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

// Razorpay Checkout: checkout.js is injected ON DEMAND from checkout.razorpay.com when a
// payment starts (src/payments/razorpay.ts — it is no longer in index.html) and renders its
// payment sheet in an iframe served from api.razorpay.com. Payments break if these aren't
// allow-listed.
const RAZORPAY = ["https://checkout.razorpay.com", "https://*.razorpay.com"];

// Measurement (Phase 2B). Only added to the policy when the build has
// VITE_ANALYTICS_ENABLED=true (or --mode analytics), so a default build keeps the tighter
// policy. GTM loads from googletagmanager.com; GA4 and Microsoft Clarity are GTM tags.
//  - script-src: gtm.js / gtag.js (www.googletagmanager.com), Clarity's loader
//    (www.clarity.ms/tag/<id>) and engine (scripts.clarity.ms/<ver>/clarity.js).
//  - connect-src: GA4 collect (www./region1.google-analytics.com), GTM, and Clarity's upload
//    endpoint (o.clarity.ms/collect). GA4 also posts to analytics.google.com and
//    www.google.com (both are in Google's own "GA4 without Ads features" connect-src list).
//    NOTE: "*.analytics.google.com" does NOT match the bare host analytics.google.com
//    (verified in Chrome), so the bare hosts are listed explicitly.
//  - Deliberately NOT allowed: stats.g.doubleclick.net / *.g.doubleclick.net, pagead2.*,
//    googleadservices — advertising endpoints. Google lists them only for Ads-linked
//    features, which this site does not use. See docs/nginx-csp-change.md.
//  - img-src already allows https:, which covers Clarity's c.clarity.ms/c.gif pixel.
// NOT added: worker-src/blob: (clarity.js contains no Worker; its only "blob:" use is a
// string test on image URLs), 'unsafe-inline' (so GTM Custom HTML tags cannot run — use
// templates), c.bing.com (not requested by the Clarity loader or engine).
// Keep in sync with public/_headers and the nginx CSP (docs/nginx-csp-change.md).
const ANALYTICS_SCRIPT = ["https://www.googletagmanager.com", "https://www.clarity.ms", "https://scripts.clarity.ms"];
const ANALYTICS_CONNECT = [
  "https://*.googletagmanager.com",
  "https://*.google-analytics.com",
  "https://*.analytics.google.com",
  "https://analytics.google.com",
  "https://www.google.com",
  "https://*.clarity.ms",
];

// No MSG91 host is allow-listed on purpose: login OTP goes through our own API
// (/api/auth/send-otp, /api/auth/verify-otp), not from the browser to MSG91.
// Calling MSG91 directly cannot work from a page — its endpoint answers with a
// cross-origin 302, and a preflighted request may not follow one. See
// src/contexts/AuthContext.tsx.

/**
 * Content-Security-Policy for the production build.
 *
 * The point of this is the `javascript:` href class of bug: admin-supplied
 * banner and social links are rendered into <a href>, and React does not block
 * `javascript:` URLs. src/lib/safeUrl.ts is the actual fix; this is the net
 * under it, and it also stops any injected script from exfiltrating to a host we
 * don't talk to.
 *
 * Build-only on purpose: the dev server injects an inline react-refresh preamble
 * that `script-src 'self'` would kill. Exercise the real policy with
 * `npm run build && npm run preview`.
 */
function cspPlugin(apiBaseUrl: string, analytics: boolean): Plugin {
  // In production VITE_API_BASE_URL points at the API domain and Socket.IO
  // upgrades to a WebSocket on the same host. Reduce it to a bare origin: a CSP
  // source carrying a path ("https://api.quickqare.in/api") only matches that
  // path, which would block the socket (BookingStatusPage strips "/api" off it).
  // Empty or relative means the API is same-origin, where 'self' already covers
  // both — so the CSP and the client stay in agreement either way, because both
  // are derived from this same value at build time.
  let apiOrigin = "";
  try {
    if (apiBaseUrl.trim()) apiOrigin = new URL(apiBaseUrl.trim()).origin;
  } catch {
    /* relative base — same-origin */
  }

  const connectSrc = ["'self'", ...RAZORPAY, ...(analytics ? ANALYTICS_CONNECT : [])];
  if (apiOrigin) {
    connectSrc.push(apiOrigin, apiOrigin.replace(/^http/, "ws"));
  }

  const policy = Object.entries({
    "default-src": ["'self'"],
    // The Vite build emits no inline <script>; Razorpay is the only third party.
    "script-src": ["'self'", ...RAZORPAY, ...(analytics ? ANALYTICS_SCRIPT : [])],
    // Razorpay injects <style> blocks for its checkout overlay. (React's style
    // prop goes through the CSSOM, which CSP doesn't govern.)
    "style-src": ["'self'", "'unsafe-inline'"],
    // Banner art, partner selfies and customer-uploaded cake reference photos
    // come from object storage / CDNs we don't enumerate here. data: is the
    // inline favicon.
    "img-src": ["'self'", "data:", "https:"],
    "font-src": ["'self'", "data:"],
    "connect-src": connectSrc,
    "frame-src": RAZORPAY,
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
  })
    .map(([directive, values]) => `${directive} ${values.join(" ")}`)
    .join("; ");

  return {
    name: "quickqare-csp",
    apply: "build",
    transformIndexHtml(html) {
      return {
        html,
        tags: [
          // The session probe (/api/auth/me) fires at startup; when the API is on another origin, open that
          // connection while the scripts download instead of after they run.
          ...(apiOrigin
            ? [{ tag: "link", injectTo: "head-prepend" as const, attrs: { rel: "preconnect", href: apiOrigin, crossorigin: "use-credentials" } }]
            : []),
          {
            tag: "meta",
            injectTo: "head-prepend",
            attrs: { "http-equiv": "Content-Security-Policy", content: policy },
          },
        ],
      };
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const analytics = mode === "analytics" || env.VITE_ANALYTICS_ENABLED === "true";
  return {
    plugins: [react(), cspPlugin(env.VITE_API_BASE_URL || "", analytics)],
    // `vite build --mode analytics` is the analytics-enabled test build (npm run build:analytics).
    define: analytics ? { "import.meta.env.VITE_ANALYTICS_ENABLED": JSON.stringify("true") } : {},
    build: {
      // Lets the prerender add <link rel="modulepreload"> for the page chunk of each static page.
      manifest: true,
    },
    // Build-time prerender (scripts/prerender.mjs) bundles src/entry-server.tsx with `vite build --ssr`.
    ssr: { noExternal: ["react-router-dom"] },
    server: {
      port: 5174,
      proxy: {
        "/api": {
          target: env.VITE_API_TARGET || "http://localhost:4000",
          changeOrigin: true,
          secure: false,
        },
      },
    },
  };
});
