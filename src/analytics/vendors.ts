// Loads and unloads third-party measurement in step with consent.
//
// Rules (see docs/analytics-phase-2b.md):
//  - GTM is not requested at all until ANALYTICS consent is granted. (Nothing on the site
//    uses advertising tags yet, and loading GTM on advertising-only consent would leave the
//    GA4 tag blocked at initialisation with nothing to re-trigger it later.)
//  - Microsoft Clarity is NOT loaded here. It is a GTM tag (official template, gated on
//    analytics_storage). The frontend owns Clarity's consent *updates* (consentv2) so there
//    is exactly one source of them.
//  - Withdrawal: GA4 stops (its tags require analytics_storage), but Clarity's script stays
//    loaded and, per Microsoft, keeps sending cookieless "no-consent mode" data to
//    clarity.ms. There is no documented stop API, so the only reliable way to stop it is to
//    reload the page — GTM is then not loaded (consent is denied) and nothing runs.

import { getGtmId, isAnalyticsEnabled } from "./config";
import {
  getConsent,
  subscribeConsent,
  type ConsentChangeSource,
  type StoredConsent,
} from "../consent/consent";
import { resetPageViewDedupe } from "./track";

let gtmRequested = false;

export function loadGtm(): boolean {
  if (typeof document === "undefined" || !isAnalyticsEnabled() || gtmRequested) return false;
  const id = getGtmId();
  if (!id) return false;
  gtmRequested = true;
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
  const s = document.createElement("script");
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(id)}`;
  s.setAttribute("data-qq-gtm", id);
  document.head.appendChild(s);
  return true;
}

// _uetmsclkid / _uetvid are listed in this project's own Clarity loader (its "cookies" array).
const ANALYTICS_COOKIE = /^(_ga(_.*)?|_gid|_gat.*|_gcl_.*|_clck|_clsk|_uetmsclkid|_uetvid|CLID|ANONCHK|MR|MUID|SM|SRM_B)$/;

/** Best-effort removal of first-party analytics/Clarity cookies on withdrawal. */
export function clearAnalyticsCookies(): void {
  if (typeof document === "undefined") return;
  const names = document.cookie
    .split(";")
    .map((c) => c.split("=")[0].trim())
    .filter((n) => ANALYTICS_COOKIE.test(n));
  if (names.length === 0) return;
  const parts = location.hostname.split(".");
  const domains = new Set<string | null>([null]);
  for (let i = 0; i < parts.length - 1; i++) domains.add("." + parts.slice(i).join("."));
  domains.add(location.hostname);
  for (const name of names) {
    for (const d of domains) {
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${d ? `; domain=${d}` : ""}`;
    }
  }
}

type ClarityFn = (...args: unknown[]) => void;

/**
 * Tell Clarity (if its GTM tag has already created window.clarity) what the visitor allows.
 * Uses consentv2 — the documented current API; clarity("consent", …) is slated for
 * deprecation. Both keys are required and the "S" in ad_Storage/analytics_Storage is capital.
 * If Clarity has not loaded yet, nothing is lost: it reads Google Consent Mode on its own.
 */
export function syncClarity(c: StoredConsent | null): void {
  const clarity = (window as unknown as { clarity?: ClarityFn }).clarity;
  if (typeof clarity !== "function") return;
  try {
    clarity("consentv2", {
      ad_Storage: c?.advertising ? "granted" : "denied",
      analytics_Storage: c?.analytics ? "granted" : "denied",
    });
  } catch {
    /* never let a vendor error break the app */
  }
}

/** Replaceable in tests; jsdom cannot reload. */
export const pageReloader = { reload: () => window.location.reload() };
const RELOAD_DELAY_MS = 150;

let reloadPending = false;
/** True once a withdrawal in ANOTHER tab means this tab should reload at its next navigation. */
export function consumePendingReload(): boolean {
  const r = reloadPending;
  reloadPending = false;
  return r;
}

let wired = false;
let prev: StoredConsent | null = null;

function onChange(c: StoredConsent | null, source: ConsentChangeSource = "local"): void {
  const was = prev?.analytics === true;
  const now = c?.analytics === true;
  prev = c;

  if (now) {
    loadGtm();
    reloadPending = false;
  } else {
    // Allow the next grant to re-send the current page view.
    resetPageViewDedupe();
  }
  syncClarity(c);

  if (was && !now) {
    clearAnalyticsCookies();
    if (gtmRequested) {
      if (source === "local") {
        // The visitor just withdrew here: tear everything down so Clarity stops for real.
        // Cart/location live in localStorage, so a reload loses nothing.
        setTimeout(() => pageReloader.reload(), RELOAD_DELAY_MS);
      } else {
        // Withdrawn in another tab. Never yank this tab mid-checkout (a Razorpay sheet could
        // be open): reload at the next navigation instead.
        reloadPending = true;
      }
    }
  }
}

/** Call once at startup, after initConsent(). No-op unless analytics is enabled. */
export function initAnalytics(): void {
  if (typeof window === "undefined" || !isAnalyticsEnabled() || wired) return;
  wired = true;
  subscribeConsent(onChange);
  const current = getConsent();
  if (current) onChange(current, "local"); // returning visitor with a saved choice
}

export function __resetVendorsForTests(): void {
  wired = false;
  gtmRequested = false;
  reloadPending = false;
  prev = null;
}
