// Data-layer gateway. Nothing else in the app may push analytics events.
//
// This is an ALLOW-list, not a block-list: an event must be known, every
// parameter must be declared for that event, and every value must pass its type,
// length and pattern check. Anything else rejects the WHOLE event (a half-sent
// event is worse than none). Unknown or malformed input never reaches GTM.
//
// Phase 2B only wires page_view_spa. The other client events are validated and
// ready for Phase 11; purchase / booking_completed / booking_cancelled / refund
// are refused here on purpose — they must come from the server after the backend
// has verified the payment (Measurement Protocol / server GTM).

import { isAnalyticsEnabled, sensitiveRoutePolicy } from "./config";
import { hasAnalyticsConsent } from "../consent/consent";
import { containsPii, sanitizePath, sanitizeTitle } from "./sanitize";
import { isSensitivePath } from "./sensitive";

type Spec =
  | { kind: "string"; max: number; pattern?: RegExp; oneOf?: readonly string[]; noScan?: boolean }
  | { kind: "number"; min: number; max: number; int?: boolean }
  | { kind: "boolean" }
  | { kind: "items" };
type Schema = Record<string, Spec>;

const str = (max: number, extra: Partial<Extract<Spec, { kind: "string" }>> = {}): Spec => ({ kind: "string", max, ...extra });
const num = (min: number, max: number, int = false): Spec => ({ kind: "number", min, max, int });
const bool: Spec = { kind: "boolean" };
const ITEMS: Spec = { kind: "items" };

const ID = /^[A-Za-z0-9_.:-]{1,64}$/;
const SLUG = /^[a-z0-9_-]{1,40}$/;
const CURRENCY = str(3, { oneOf: ["INR"] });

const ITEM_SCHEMA: Schema = {
  item_id: str(64, { pattern: ID, noScan: true }),
  item_name: str(100),
  item_category: str(64),
  item_variant: str(64),
  price: num(0, 10_000_000),
  quantity: num(1, 99, true),
  index: num(0, 500, true),
  duration_min: num(0, 1440),
};

const ECOMMERCE: Schema = { currency: CURRENCY, value: num(0, 10_000_000), items: ITEMS };

interface EventDef {
  schema: Schema;
  required?: string[];
}

const EVENTS: Record<string, EventDef> = {
  page_view_spa: {
    schema: {
      page_location: str(300, { pattern: /^https?:\/\/[^\s?#]+$/, noScan: true }),
      page_path: str(200, { pattern: /^\/[^\s?#]*$/, noScan: true }),
      page_title: str(120),
      // Previous page (sanitised) or the external referrer's ORIGIN only.
      page_referrer: str(300, { pattern: /^https?:\/\/[^\s?#]+$/, noScan: true }),
      page_sensitive: bool,
    },
    required: ["page_path"],
  },
  view_item_list: {
    schema: { item_list_id: str(64, { pattern: ID, noScan: true }), item_list_name: str(100), items: ITEMS },
    required: ["items"],
  },
  select_item: { schema: { item_list_id: str(64, { pattern: ID, noScan: true }), items: ITEMS }, required: ["items"] },
  view_item: { schema: { items: ITEMS }, required: ["items"] },
  pincode_checked: {
    schema: {
      serviceable: bool,
      // First 3 digits only — the full pincode is not sent without owner/legal approval.
      pincode_prefix: str(3, { pattern: /^\d{3}$/, noScan: true }),
      source: str(12, { oneOf: ["typed", "geolocation"] }),
    },
    required: ["serviceable"],
  },
  add_to_cart: { schema: ECOMMERCE, required: ["items"] },
  remove_from_cart: { schema: ECOMMERCE, required: ["items"] },
  view_cart: { schema: ECOMMERCE, required: ["items"] },
  login: { schema: { method: str(12, { oneOf: ["phone_otp"] }) }, required: ["method"] },
  slot_selected: {
    schema: {
      date_bucket: str(10, { oneOf: ["today", "tomorrow", "later"] }),
      time_window: str(24, { pattern: /^[\w :./–-]{1,24}$/ }),
      lead_time_hours: num(0, 8760),
    },
  },
  begin_checkout: {
    // `coupon` must be an admin promo code, never a personal referral code.
    schema: { ...ECOMMERCE, coupon: str(24, { pattern: /^[A-Za-z0-9_-]{1,24}$/ }) },
    required: ["items"],
  },
  coupon_applied: {
    schema: { coupon_code_category: str(40, { pattern: SLUG, noScan: true }), discount_value: num(0, 10_000_000) },
    required: ["coupon_code_category"],
  },
  add_payment_info: {
    schema: { payment_type: str(12, { oneOf: ["upi", "card", "netbanking", "wallet", "other"] }) },
    required: ["payment_type"],
  },
  app_download_click: {
    schema: {
      link_url: str(200, { pattern: /^https:\/\/[^\s?#]+$/, noScan: true }),
      placement: str(40, { pattern: SLUG, noScan: true }),
      utm_source: str(60, { pattern: /^[A-Za-z0-9_.-]{1,60}$/ }),
      utm_medium: str(60, { pattern: /^[A-Za-z0-9_.-]{1,60}$/ }),
      utm_campaign: str(60, { pattern: /^[A-Za-z0-9_.-]{1,60}$/ }),
    },
  },
};

/** Must be sent from the server after the backend verifies the transaction. */
export const SERVER_SIDE_ONLY_EVENTS: ReadonlySet<string> = new Set([
  "purchase",
  "booking_completed",
  "booking_cancelled",
  "refund",
]);

export type ValidationResult =
  | { ok: true; event: string; data: Record<string, unknown> }
  | { ok: false; reason: string };

const fail = (reason: string): ValidationResult => ({ ok: false, reason });

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
}

function checkValue(spec: Spec, value: unknown, path: string): string | null {
  switch (spec.kind) {
    case "string":
      if (typeof value !== "string") return `${path}: expected string`;
      if (value.length === 0 || value.length > spec.max) return `${path}: length must be 1-${spec.max}`;
      if (spec.oneOf && !spec.oneOf.includes(value)) return `${path}: not an allowed value`;
      if (spec.pattern && !spec.pattern.test(value)) return `${path}: wrong format`;
      if (!spec.oneOf && !spec.noScan && containsPii(value)) return `${path}: looks like personal data`;
      return null;
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) return `${path}: expected finite number`;
      if (value < spec.min || value > spec.max) return `${path}: out of range`;
      if (spec.int && !Number.isInteger(value)) return `${path}: expected integer`;
      return null;
    case "boolean":
      return typeof value === "boolean" ? null : `${path}: expected boolean`;
    case "items": {
      if (!Array.isArray(value) || value.length < 1 || value.length > 50) return `${path}: expected 1-50 items`;
      for (let i = 0; i < value.length; i++) {
        const it = value[i];
        if (!isPlainObject(it)) return `${path}[${i}]: expected object`;
        const err = checkObject(ITEM_SCHEMA, it, `${path}[${i}]`);
        if (err) return err;
        if (it.item_id === undefined && it.item_name === undefined) return `${path}[${i}]: needs item_id or item_name`;
      }
      return null;
    }
  }
}

function checkObject(schema: Schema, obj: Record<string, unknown>, path: string): string | null {
  for (const key of Object.keys(obj)) {
    if (!Object.prototype.hasOwnProperty.call(schema, key)) return `${path}.${key}: unknown parameter`;
    // An explicit undefined means "clear this value" (GTM resets a data-layer key set to undefined).
    if (obj[key] === undefined) continue;
    const err = checkValue(schema[key], obj[key], `${path}.${key}`);
    if (err) return err;
  }
  return null;
}

/** Pure validation — no consent check, no side effects. Used by track() and the tests. */
export function validateEvent(event: unknown, params: unknown): ValidationResult {
  if (typeof event !== "string") return fail("event name must be a string");
  if (SERVER_SIDE_ONLY_EVENTS.has(event)) return fail(`${event} must be sent server-side`);
  if (!Object.prototype.hasOwnProperty.call(EVENTS, event)) return fail(`unknown event ${event}`);
  const def = EVENTS[event];

  const p = params === undefined ? {} : params;
  if (!isPlainObject(p)) return fail("params must be a plain object");

  const err = checkObject(def.schema, p, event);
  if (err) return fail(err);
  for (const r of def.required ?? []) if (p[r] === undefined) return fail(`${event}.${r}: required`);
  if (p.value !== undefined && p.currency === undefined) return fail(`${event}: value needs currency`);

  // Copy only validated keys; `event` is added by the caller last so params can never override it.
  const data: Record<string, unknown> = {};
  for (const k of Object.keys(p)) data[k] = p[k];
  return { ok: true, event, data };
}

function reject(reason: string): false {
  if (import.meta.env?.DEV) console.warn(`[analytics] dropped event: ${reason}`);
  return false;
}

/** Validates, checks consent, and pushes to the data layer. Returns whether it was pushed. */
export function track(event: string, params?: Record<string, unknown>): boolean {
  if (typeof window === "undefined") return false;
  if (!isAnalyticsEnabled()) return false;
  const v = validateEvent(event, params);
  if (!v.ok) return reject(v.reason);
  if (!hasAnalyticsConsent()) return false; // nothing is queued while consent is absent
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ ...v.data, event: v.event });
  return true;
}

// ── SPA page views ────────────────────────────────────────────────────────────
// This is the ONLY source of GA4 page_view (see docs/analytics-phase-2b.md): the
// GA4 "page changes based on browser history events" option must be OFF and the
// Google tag must have send_page_view=false, otherwise every navigation counts twice.
// It also supplies a sanitised page_location so booking ids never reach GA4.
//
// Automatic GA4 events (user_engagement) ignore the page_view event's parameters and read the
// raw browser URL/title/referrer. Before every page view we therefore also push a global
// gtag "set" of the sanitised values (verified in Chrome against the real gtag.js: later
// automatic events then carry them). Sensitive routes are not measured at all by default —
// see isMeasurementBlocked().

interface PageState {
  path: string;
  location?: string;
  referrer?: string;
  /** What the NEXT page should report as its referrer. */
  carry?: string;
}
let current: PageState | null = null; // the page the visitor is on now (tracked or not)
let sentPath: string | null = null; // the page we last SENT a view for
let firstReferrer: string | undefined | null = null; // null = not computed yet

/** True when nothing may be measured on this route (sensitive route under the "block" policy). */
export function isMeasurementBlocked(pathname: string): boolean {
  return sensitiveRoutePolicy() === "block" && isSensitivePath(pathname);
}

/** Forget what was sent so the next call re-sends (consent granted again, or withdrawn). */
export function resetPageViewDedupe(): void {
  sentPath = null;
}

export function __resetPageStateForTests(): void {
  current = null;
  sentPath = null;
  firstReferrer = null;
}

/**
 * document.referrer reduced to something safe: internal → origin+path, external → origin only.
 * A referrer that is the page itself (a reload, a self-link, or Chrome reporting the page as its
 * own referrer after location.reload()) is not a referrer at all. An internal sensitive page is
 * never revealed under the "block" policy.
 */
function landingReferrer(currentPath: string): string | undefined {
  if (typeof document === "undefined" || !document.referrer) return undefined;
  try {
    const u = new URL(document.referrer);
    if (!/^https?:$/.test(u.protocol)) return undefined;
    if (typeof window !== "undefined" && u.origin === window.location.origin) {
      if (isMeasurementBlocked(u.pathname)) return undefined;
      const ref = sanitizePath(u.pathname);
      return ref === currentPath ? undefined : u.origin + ref;
    }
    return u.origin + "/";
  } catch {
    return undefined;
  }
}

/** Global gtag "set": makes GA4's automatic events carry the sanitised page context. */
function pushPageContext(ctx: { page_location?: string; page_title: string; page_referrer: string }): void {
  window.dataLayer = window.dataLayer || [];
  // GTM only recognises gtag commands pushed as the `arguments` object (see consent.ts).
  function gtag(..._a: unknown[]) {
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer!.push(arguments);
  }
  const data: Record<string, string> = { page_title: ctx.page_title, page_referrer: ctx.page_referrer };
  if (ctx.page_location) data.page_location = ctx.page_location;
  gtag("set", data);
}

/**
 * Records the current page and sends its page_view_spa (if analytics consent exists).
 * Call it on EVERY route change, consent or not: the referrer chain must stay correct
 * for a visitor who grants consent on their third page.
 *
 * Every push carries page_location, page_title, page_referrer and page_sensitive. A key
 * with no value is sent as an explicit undefined, which makes GTM clear it — so a
 * previous page's value can never leak into the next view.
 */
export function trackPageView(pathname: string, title: string): boolean {
  const path = sanitizePath(pathname);
  const blocked = isMeasurementBlocked(pathname) || isMeasurementBlocked(path);
  if (!current || current.path !== path) {
    if (firstReferrer === null) firstReferrer = landingReferrer(path);
    const hasWindow = typeof window !== "undefined" && /^https?:$/.test(window.location.protocol);
    const location = hasWindow ? window.location.origin + path : undefined;
    const prevCarry = current ? current.carry : firstReferrer;
    // A page can never be its own referrer (reload, same-page link, consent re-send).
    const referrer = prevCarry && prevCarry !== location ? prevCarry : undefined;
    current = {
      path,
      location,
      referrer,
      // Sensitive pages are invisible to analytics, so they do not become the next referrer either.
      carry: blocked ? referrer : location,
    };
  }
  if (blocked) {
    sentPath = null;
    return false;
  }
  if (path === sentPath) return false; // StrictMode double-effect, re-render
  const params = {
    page_path: path,
    page_location: current.location,
    page_title: sanitizeTitle(title) || "QuickQare",
    page_referrer: current.referrer,
    page_sensitive: isSensitivePath(path),
  };
  // Validate first so a rejected event never leaves a stray "set" behind.
  if (!isAnalyticsEnabled() || !hasAnalyticsConsent() || !validateEvent("page_view_spa", params).ok) {
    return track("page_view_spa", params);
  }
  pushPageContext({
    page_location: params.page_location,
    page_title: params.page_title,
    page_referrer: params.page_referrer ?? "",
  });
  const sent = track("page_view_spa", params);
  if (sent) sentPath = path;
  return sent;
}
