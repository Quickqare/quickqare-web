// QuickQare consent state (Google Consent Mode v2, "basic" implementation).
//
//  - Every signal is DENIED until the visitor chooses. No Google/Clarity script
//    is even loaded before that (see analytics/vendors.ts).
//  - Initial rollout is GA4 measurement ONLY. ad_storage, ad_user_data and
//    ad_personalization are ALWAYS denied (ADVERTISING_AVAILABLE = false), whatever
//    is stored or ticked, and the UI offers no advertising choice. The "advertising"
//    field stays in the stored shape so enabling it later needs no data migration —
//    that change must also bump CONSENT_VERSION and update the privacy policy.
//  - The choice is validated when read back, versioned, and expires.
//  - Works with localStorage unavailable (private mode, blocked storage): the
//    choice then lives in memory for the page session only.
//  - SSR-safe: nothing touches window/localStorage at import time.

export const CONSENT_STORAGE_KEY = "qq_consent_v1";
/** Bump to force every visitor to be asked again (e.g. when the purposes change). */
export const CONSENT_VERSION = 1;
/**
 * Advertising measurement (ad_storage / ad_user_data) is not offered in the GA4-only rollout.
 * Flip only together with: the banner, the privacy policy, a CONSENT_VERSION bump and the
 * GTM/Google Ads setup. ad_personalization stays denied regardless.
 */
export const ADVERTISING_AVAILABLE = false;
const DEFAULT_MAX_AGE_DAYS = 180;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface ConsentChoice {
  analytics: boolean;
  advertising: boolean;
}

export interface StoredConsent extends ConsentChoice {
  v: number;
  /** Epoch ms when the choice was made. */
  ts: number;
  /** Epoch ms after which the choice is void and we ask again. */
  exp: number;
}

export type ConsentSignal = "granted" | "denied";
export interface ConsentSignals {
  analytics_storage: ConsentSignal;
  ad_storage: ConsentSignal;
  ad_user_data: ConsentSignal;
  ad_personalization: ConsentSignal;
}

declare global {
  interface Window {
    dataLayer?: unknown[];
    qqOpenConsent?: () => void;
  }
}

export function getConsentMaxAgeMs(): number {
  const raw = Number(import.meta.env?.VITE_CONSENT_MAX_AGE_DAYS);
  const days = Number.isFinite(raw) && raw >= 1 && raw <= 395 ? raw : DEFAULT_MAX_AGE_DAYS;
  return days * DAY_MS;
}

// ── Google Consent Mode ───────────────────────────────────────────────────────

// gtag() MUST push the `arguments` object, not an array: GTM only recognises
// consent commands in that shape. (A rest-args version silently does nothing.)
function gtag(..._args: unknown[]): void {
  if (typeof window === "undefined") return;
  window.dataLayer = window.dataLayer || [];
  // eslint-disable-next-line prefer-rest-params
  window.dataLayer.push(arguments);
}

export function toSignals(choice: ConsentChoice | null): ConsentSignals {
  const analytics: ConsentSignal = choice?.analytics ? "granted" : "denied";
  const advertising: ConsentSignal = ADVERTISING_AVAILABLE && choice?.advertising ? "granted" : "denied";
  return {
    analytics_storage: analytics,
    ad_storage: advertising,
    ad_user_data: advertising,
    // Personalised advertising stays off for this implementation.
    ad_personalization: "denied",
  };
}

// ── State ─────────────────────────────────────────────────────────────────────

let state: StoredConsent | null = null;
let initialised = false;
let storageListenerAttached = false;
export type ConsentChangeSource = "local" | "remote";
type ConsentListener = (c: StoredConsent | null, source: ConsentChangeSource) => void;
const listeners = new Set<ConsentListener>();
const openListeners = new Set<() => void>();

function storage(): Storage | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null; // access itself can throw when storage is blocked
  }
}

/** Validates an untrusted stored value. Returns null for anything not exactly right. */
export function parseStoredConsent(raw: unknown, now: number = Date.now()): StoredConsent | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 500) return null;
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const o = obj as Record<string, unknown>;
  if (o.v !== CONSENT_VERSION) return null;
  if (typeof o.analytics !== "boolean" || typeof o.advertising !== "boolean") return null;
  if (typeof o.ts !== "number" || !Number.isFinite(o.ts)) return null;
  if (typeof o.exp !== "number" || !Number.isFinite(o.exp)) return null;
  if (o.ts > now + DAY_MS) return null; // clock-skew tolerance, but not the future
  if (o.exp <= now) return null; // expired
  if (o.exp - o.ts > getConsentMaxAgeMs() + DAY_MS) return null; // tampered lifetime
  // A choice saved by an earlier build that offered advertising is honoured for analytics only.
  return { v: CONSENT_VERSION, analytics: o.analytics, advertising: ADVERTISING_AVAILABLE && o.advertising, ts: o.ts, exp: o.exp };
}

function readStored(): StoredConsent | null {
  const s = storage();
  if (!s) return null;
  try {
    const raw = s.getItem(CONSENT_STORAGE_KEY);
    if (raw === null) return null;
    const parsed = parseStoredConsent(raw);
    if (!parsed) s.removeItem(CONSENT_STORAGE_KEY); // invalid or expired → ask again
    return parsed;
  } catch {
    return null;
  }
}

function writeStored(c: StoredConsent): void {
  try {
    storage()?.setItem(CONSENT_STORAGE_KEY, JSON.stringify(c));
  } catch {
    /* quota / blocked → memory-only for this page session */
  }
}

function sameChoice(a: StoredConsent | null, b: StoredConsent | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.analytics === b.analytics && a.advertising === b.advertising && a.ts === b.ts;
}

/** Sets the in-memory state, tells Google, and notifies subscribers. */
function apply(next: StoredConsent | null, source: ConsentChangeSource = "local"): void {
  if (sameChoice(state, next)) return;
  state = next;
  gtag("consent", "update", toSignals(next));
  if (typeof window !== "undefined") {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ event: "qq_consent_update" });
  }
  listeners.forEach((fn) => fn(state, source));
}

/**
 * Call once, synchronously, before anything that could load a tag. Pushes the
 * denied defaults, then replays a valid saved choice. Safe to call repeatedly.
 */
export function initConsent(): void {
  if (typeof window === "undefined" || initialised) return;
  initialised = true;

  gtag("consent", "default", toSignals(null));
  gtag("set", "ads_data_redaction", true);
  gtag("set", "url_passthrough", false);

  const saved = readStored();
  if (saved) {
    state = saved;
    gtag("consent", "update", toSignals(saved));
    window.dataLayer!.push({ event: "qq_consent_update" });
  }

  if (!storageListenerAttached) {
    storageListenerAttached = true;
    // Another tab changed (or cleared) the choice → follow it.
    window.addEventListener("storage", (e) => {
      if (e.key !== null && e.key !== CONSENT_STORAGE_KEY) return;
      apply(readStored(), "remote");
    });
  }
}

// ── Reading ───────────────────────────────────────────────────────────────────

/** Current choice, or null if the visitor has not decided (or it expired). */
export function getConsent(): StoredConsent | null {
  return state;
}
export const hasAnalyticsConsent = (): boolean => state?.analytics === true;
export const hasAdvertisingConsent = (): boolean => state?.advertising === true;

export function subscribeConsent(fn: ConsentListener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

// ── Writing ───────────────────────────────────────────────────────────────────

export function saveConsent(choice: ConsentChoice): StoredConsent {
  const now = Date.now();
  const c: StoredConsent = {
    v: CONSENT_VERSION,
    analytics: choice.analytics === true,
    advertising: ADVERTISING_AVAILABLE && choice.advertising === true,
    ts: now,
    exp: now + getConsentMaxAgeMs(),
  };
  writeStored(c);
  apply(c);
  return c;
}

/** Accepts everything that is currently offered (analytics only). */
export const acceptAll = (): StoredConsent => saveConsent({ analytics: true, advertising: true });
export const rejectNonEssential = (): StoredConsent => saveConsent({ analytics: false, advertising: false });
/** Withdrawal is a rejection recorded now: both purposes off, cookies cleared by the vendor sync. */
export const withdrawConsent = rejectNonEssential;

// ── Re-opening the preferences UI ─────────────────────────────────────────────

export function onOpenConsentPreferences(fn: () => void): () => void {
  openListeners.add(fn);
  return () => {
    openListeners.delete(fn);
  };
}
export function openConsentPreferences(): void {
  openListeners.forEach((fn) => fn());
}

/** Test helper: forget everything so each test starts from a clean module. */
export function __resetConsentForTests(): void {
  state = null;
  initialised = false;
  listeners.clear();
  openListeners.clear();
}
