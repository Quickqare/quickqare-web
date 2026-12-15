// Loads and unloads third-party measurement in step with consent.
//
// Basic Consent Mode: GTM is not requested at all until the visitor grants
// analytics and/or advertising. Microsoft Clarity is NOT loaded by this code —
// it is a GTM tag (official template) gated on analytics_storage — but we tell it
// about consent changes and clear its cookies on withdrawal.

import { getGtmId, isAnalyticsEnabled } from "./config";
import { subscribeConsent, getConsent, type StoredConsent } from "../consent/consent";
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

const ANALYTICS_COOKIE = /^(_ga(_.*)?|_gid|_gat.*|_gcl_.*|_clck|_clsk|CLID|ANONCHK|MR|MUID|SM|SRM_B)$/;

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

/** Tell Clarity (if its GTM tag has loaded it) what the visitor allows. */
export function syncClarity(c: StoredConsent | null): void {
  const clarity = (window as unknown as { clarity?: ClarityFn }).clarity;
  if (typeof clarity !== "function") return;
  try {
    if (c?.analytics) clarity("consentv2", { ad_Storage: c.advertising ? "granted" : "denied", analytics_Storage: "granted" });
    else clarity("consent", false); // stops recording and erases Clarity's cookies
  } catch {
    /* never let a vendor error break the app */
  }
}

let wired = false;
let prev: StoredConsent | null = null;

function onChange(c: StoredConsent | null): void {
  if (c && (c.analytics || c.advertising)) loadGtm();
  if (!c?.analytics) {
    // Allow the next grant to re-send the current page view.
    resetPageViewDedupe();
    if (prev?.analytics || prev?.advertising) clearAnalyticsCookies();
  }
  syncClarity(c);
  prev = c;
}

/** Call once at startup, after initConsent(). No-op unless analytics is enabled. */
export function initAnalytics(): void {
  if (typeof window === "undefined" || !isAnalyticsEnabled() || wired) return;
  wired = true;
  subscribeConsent(onChange);
  const current = getConsent();
  if (current) onChange(current); // returning visitor with a saved choice
}

export function __resetVendorsForTests(): void {
  wired = false;
  gtmRequested = false;
  prev = null;
}
