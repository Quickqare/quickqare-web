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

import { GA_MEASUREMENT_ID, getGtmId, isAnalyticsEnabled } from "./config";
import {
  getConsent,
  hasAnalyticsConsent,
  subscribeConsent,
  type ConsentChangeSource,
  type StoredConsent,
} from "../consent/consent";
import { runWhenIdle } from "./activity";
import { isMeasurementBlocked, resetPageViewDedupe } from "./track";

let gtmRequested = false;

// ── The measurement gate ──────────────────────────────────────────────────────
// Google's documented per-property opt-out: while window["ga-disable-<GA4 ID>"] is true, gtag
// sends NOTHING for that property — including the automatic user_engagement event that no
// data-layer parameter can sanitise. It takes effect immediately and works whether or not the
// tab can be reloaded, so it is how withdrawal (any tab) and sensitive routes are enforced.
// (Verified against the real gtag.js in Chrome: docs/ga4-automatic-events-privacy.md.)

function setGaDisabled(disabled: boolean): void {
  (window as unknown as Record<string, unknown>)[`ga-disable-${GA_MEASUREMENT_ID}`] = disabled;
}

/** Measurement is allowed only with analytics consent AND on a route that may be measured. */
export function applyMeasurementGate(pathname: string = window.location.pathname): void {
  if (typeof window === "undefined") return;
  setGaDisabled(!hasAnalyticsConsent() || isMeasurementBlocked(pathname));
}

export function loadGtm(): boolean {
  if (typeof document === "undefined" || !isAnalyticsEnabled() || gtmRequested) return false;
  // Never even load Google's script on a route that must not be measured (e.g. a deep link to
  // /bookings/<id>): it is loaded on the first measurable route instead.
  if (isMeasurementBlocked(window.location.pathname)) return false;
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

/** Called on every route change: sets the gate for that route, and loads GTM once measurable. */
export function syncVendorsForRoute(pathname: string): void {
  if (!isAnalyticsEnabled()) return;
  applyMeasurementGate(pathname);
  if (hasAnalyticsConsent() && !isMeasurementBlocked(pathname)) loadGtm();
}

// Cookie NAMES only, and only ones Google/Clarity create. Third-party vendor cookies (Bing/Clarity
// MUID, SM, MR …) live on other domains and cannot be seen or cleared from here; they are
// deliberately NOT in this list so a similarly named first-party cookie could never be hit.
const ANALYTICS_COOKIE = /^(_ga|_ga_[A-Za-z0-9]+|_gid|_gat(_.*)?|_gcl_[a-z]+|_gac_.*|_dc_gtm_.*|_clck|_clsk|_uetmsclkid|_uetvid)$/;

/** Every domain a cookie for this host could have been scoped to: host-only (null), the host, and each parent. */
export function cookieDomainCandidates(hostname: string): Array<string | null> {
  const out: Array<string | null> = [null];
  if (!hostname || /^[\d.]+$/.test(hostname) || hostname.includes(":")) return out; // IP / localhost-style
  const parts = hostname.split(".");
  out.push(hostname);
  for (let i = 0; i < parts.length - 1; i++) out.push("." + parts.slice(i).join("."));
  return out;
}

/**
 * Best-effort removal of first-party analytics cookies — host-only AND domain-level
 * (e.g. .quickqare.in, where GA writes _ga/_ga_* by default). Auth and payment cookies never
 * match the allow-list. Returns the names it tried to clear.
 */
export function clearAnalyticsCookies(): string[] {
  if (typeof document === "undefined") return [];
  const names = [
    ...new Set(
      document.cookie
        .split(";")
        .map((c) => c.split("=")[0].trim())
        .filter((n) => ANALYTICS_COOKIE.test(n))
    ),
  ];
  if (names.length === 0) return names;
  const domains = cookieDomainCandidates(location.hostname);
  for (const name of names) {
    for (const d of domains) {
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; max-age=0; path=/${d ? `; domain=${d}` : ""}`;
    }
  }
  return names;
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

let reloadToken = 0;

/**
 * Reload this tab once nothing critical (booking form, payment) is running, unless the visitor has
 * granted consent again in the meantime. A reload is what stops Clarity (no stop API) and drops GTM.
 */
function scheduleTeardownReload(delayMs: number): void {
  const token = ++reloadToken;
  setTimeout(() => {
    runWhenIdle(() => {
      if (token === reloadToken && !hasAnalyticsConsent()) pageReloader.reload();
    });
  }, delayMs);
}

let wired = false;
let prev: StoredConsent | null = null;
let restoreHistory: (() => void) | null = null;

function onChange(c: StoredConsent | null, source: ConsentChangeSource = "local"): void {
  const was = prev?.analytics === true;
  const now = c?.analytics === true;
  prev = c;

  // FIRST, before anything else can run: stop (or allow) Google measurement in THIS tab.
  applyMeasurementGate();

  if (now) {
    reloadToken++; // a pending teardown no longer applies
    loadGtm();
  } else {
    // Allow the next grant to re-send the current page view.
    resetPageViewDedupe();
  }
  syncClarity(c);

  if (was && !now) {
    clearAnalyticsCookies();
    if (gtmRequested) {
      // Local: the visitor just withdrew here. Remote: another tab did — GA is already switched
      // off above, so measurement has stopped; the reload then drops GTM/Clarity entirely, but
      // only once no booking form or payment is open (never yank a customer mid-checkout).
      // Cart/location live in localStorage, so a reload loses nothing.
      scheduleTeardownReload(source === "local" ? RELOAD_DELAY_MS : 0);
    }
  }
}

/** Switches the gate BEFORE a navigation lands, so no automatic event can fire on a blocked route. */
function watchRoutes(): () => void {
  const origPush = history.pushState;
  const origReplace = history.replaceState;
  const gateFor = (url: string | URL | null | undefined) => {
    if (url === undefined || url === null) return;
    try {
      applyMeasurementGate(new URL(String(url), window.location.href).pathname);
    } catch {
      /* malformed URL: the router will reject it too */
    }
  };
  history.pushState = function (this: History, data: unknown, unused: string, url?: string | URL | null) {
    gateFor(url);
    return origPush.call(this, data, unused, url);
  };
  history.replaceState = function (this: History, data: unknown, unused: string, url?: string | URL | null) {
    gateFor(url);
    return origReplace.call(this, data, unused, url);
  };
  const onPop = () => syncVendorsForRoute(window.location.pathname);
  window.addEventListener("popstate", onPop);
  return () => {
    history.pushState = origPush;
    history.replaceState = origReplace;
    window.removeEventListener("popstate", onPop);
  };
}

/** Call once at startup, after initConsent(). No-op unless analytics is enabled. */
export function initAnalytics(): void {
  if (typeof window === "undefined" || !isAnalyticsEnabled() || wired) return;
  wired = true;
  applyMeasurementGate();
  restoreHistory = watchRoutes();
  subscribeConsent(onChange);
  const current = getConsent();
  if (current) onChange(current, "local"); // returning visitor with a saved choice
  // Without consent nothing of ours should be on the device: sweep leftovers (e.g. cookies from
  // an earlier GA install on the parent domain, or a withdrawal that was interrupted).
  else clearAnalyticsCookies();
}

export function __resetVendorsForTests(): void {
  restoreHistory?.();
  restoreHistory = null;
  wired = false;
  gtmRequested = false;
  reloadToken = 0;
  prev = null;
}
