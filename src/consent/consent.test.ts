import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CONSENT_STORAGE_KEY,
  CONSENT_VERSION,
  __resetConsentForTests,
  acceptAll,
  getConsent,
  hasAdvertisingConsent,
  hasAnalyticsConsent,
  initConsent,
  parseStoredConsent,
  rejectNonEssential,
  saveConsent,
  subscribeConsent,
  toSignals,
  withdrawConsent,
} from "./consent";

const DAY = 86_400_000;
const dl = () => (window.dataLayer ?? []) as unknown[];
/** Consent commands are `arguments` objects, not arrays — that is what GTM reads. */
const consentCalls = () =>
  dl()
    .filter((x) => x && typeof x === "object" && !Array.isArray(x) && (x as ArrayLike<unknown>)[0] === "consent")
    .map((x) => Array.from(x as ArrayLike<unknown>));

function stored(over: Record<string, unknown> = {}) {
  const now = Date.now();
  return JSON.stringify({ v: CONSENT_VERSION, analytics: true, advertising: false, ts: now, exp: now + 30 * DAY, ...over });
}

beforeEach(() => {
  localStorage.clear();
  window.dataLayer = [];
  __resetConsentForTests();
});
afterEach(() => vi.unstubAllEnvs());

describe("initialisation", () => {
  it("pushes all four signals as denied, with personalisation off, before anything else", () => {
    initConsent();
    const first = consentCalls()[0];
    expect(first.slice(0, 2)).toEqual(["consent", "default"]);
    expect(first[2]).toEqual({
      analytics_storage: "denied",
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
    });
    expect(getConsent()).toBeNull();
    expect(hasAnalyticsConsent()).toBe(false);
  });

  it("is idempotent", () => {
    initConsent();
    initConsent();
    expect(consentCalls().filter((c) => c[1] === "default")).toHaveLength(1);
  });

  it("replays a valid saved choice as an update right after the default", () => {
    localStorage.setItem(CONSENT_STORAGE_KEY, stored({ analytics: true, advertising: false }));
    initConsent();
    const calls = consentCalls();
    expect(calls.map((c) => c[1])).toEqual(["default", "update"]);
    expect(calls[1][2]).toMatchObject({ analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied" });
    expect(hasAnalyticsConsent()).toBe(true);
  });

  it("a choice saved by an earlier build with advertising=true is honoured for analytics only", () => {
    localStorage.setItem(CONSENT_STORAGE_KEY, stored({ analytics: true, advertising: true }));
    initConsent();
    expect(consentCalls()[1][2]).toMatchObject({
      analytics_storage: "granted",
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
    });
    expect(hasAdvertisingConsent()).toBe(false);
  });

  it("never grants ad_personalization, even on Accept all", () => {
    initConsent();
    acceptAll();
    expect(toSignals(getConsent()).ad_personalization).toBe("denied");
    const last = consentCalls().slice(-1)[0];
    expect((last[2] as Record<string, string>).ad_personalization).toBe("denied");
  });
});

describe("accept / reject / withdraw / preferences", () => {
  beforeEach(() => initConsent());

  it("accept grants analytics only (GA4-only rollout) and persists", () => {
    acceptAll();
    expect(hasAnalyticsConsent()).toBe(true);
    expect(hasAdvertisingConsent()).toBe(false);
    const raw = JSON.parse(localStorage.getItem(CONSENT_STORAGE_KEY)!);
    expect(raw).toMatchObject({ v: CONSENT_VERSION, analytics: true, advertising: false });
    expect(consentCalls().slice(-1)[0][2]).toEqual({
      analytics_storage: "granted",
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
    });
  });

  it("reject keeps everything denied and still records the decision", () => {
    rejectNonEssential();
    expect(hasAnalyticsConsent()).toBe(false);
    expect(getConsent()).not.toBeNull(); // decided → banner will not nag
    expect(consentCalls().slice(-1)[0][2]).toMatchObject({ analytics_storage: "denied", ad_storage: "denied" });
  });

  it("advertising signals cannot be granted, whatever is requested", () => {
    saveConsent({ analytics: true, advertising: false });
    expect(hasAnalyticsConsent()).toBe(true);
    expect(hasAdvertisingConsent()).toBe(false);
    expect(consentCalls().slice(-1)[0][2]).toMatchObject({ analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied" });
    saveConsent({ analytics: false, advertising: true });
    expect(hasAdvertisingConsent()).toBe(false);
    expect(consentCalls().slice(-1)[0][2]).toMatchObject({ analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied" });
  });

  it("withdrawing after accepting flips everything back to denied", () => {
    acceptAll();
    withdrawConsent();
    expect(hasAnalyticsConsent()).toBe(false);
    expect(hasAdvertisingConsent()).toBe(false);
    expect(JSON.parse(localStorage.getItem(CONSENT_STORAGE_KEY)!)).toMatchObject({ analytics: false, advertising: false });
  });

  it("notifies subscribers and stops after unsubscribe", () => {
    const fn = vi.fn();
    const off = subscribeConsent(fn);
    acceptAll();
    expect(fn).toHaveBeenCalledTimes(1);
    off();
    rejectNonEssential();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("coerces non-boolean input to false rather than granting", () => {
    saveConsent({ analytics: "yes" as unknown as boolean, advertising: 1 as unknown as boolean });
    expect(hasAnalyticsConsent()).toBe(false);
    expect(hasAdvertisingConsent()).toBe(false);
  });
});

describe("stored value validation", () => {
  const now = Date.now();
  it.each([
    ["not JSON", "{oops"],
    ["a JSON array", "[]"],
    ["null", "null"],
    ["wrong version", stored({ v: CONSENT_VERSION + 1 })],
    ["non-boolean analytics", stored({ analytics: "true" })],
    ["missing advertising", stored({ advertising: undefined })],
    ["expired", stored({ exp: now - 1000 })],
    ["timestamp in the far future", stored({ ts: now + 30 * DAY, exp: now + 60 * DAY })],
    ["lifetime stretched beyond the maximum", stored({ exp: now + 5000 * DAY })],
    ["null timestamp", stored({ ts: null })],
  ])("rejects %s", (_n, raw) => {
    expect(parseStoredConsent(raw, now)).toBeNull();
  });

  it("accepts a well-formed value", () => {
    expect(parseStoredConsent(stored(), now)).toMatchObject({ analytics: true, advertising: false });
  });

  it("treats an invalid stored value as 'not decided', denies, and removes it", () => {
    localStorage.setItem(CONSENT_STORAGE_KEY, stored({ analytics: "true" }));
    initConsent();
    expect(getConsent()).toBeNull();
    expect(hasAnalyticsConsent()).toBe(false);
    expect(localStorage.getItem(CONSENT_STORAGE_KEY)).toBeNull();
    expect(consentCalls().map((c) => c[1])).toEqual(["default"]);
  });

  it("asks again once the stored choice has expired", () => {
    localStorage.setItem(CONSENT_STORAGE_KEY, stored({ ts: now - 200 * DAY, exp: now - DAY }));
    initConsent();
    expect(getConsent()).toBeNull();
  });

  it("honours a configured consent lifetime", () => {
    vi.stubEnv("VITE_CONSENT_MAX_AGE_DAYS", "30");
    const before = Date.now();
    const c = saveConsent({ analytics: true, advertising: false });
    expect(c.exp - c.ts).toBe(30 * DAY);
    expect(c.ts).toBeGreaterThanOrEqual(before);
  });
});

describe("unavailable storage", () => {
  it("still works in memory when localStorage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(() => initConsent()).not.toThrow();
    expect(getConsent()).toBeNull();
    expect(() => acceptAll()).not.toThrow();
    expect(hasAnalyticsConsent()).toBe(true); // this page session only
  });
});

describe("cross-tab synchronisation", () => {
  it("follows a change made in another tab", () => {
    initConsent();
    expect(hasAnalyticsConsent()).toBe(false);
    localStorage.setItem(CONSENT_STORAGE_KEY, stored({ analytics: true }));
    window.dispatchEvent(new StorageEvent("storage", { key: CONSENT_STORAGE_KEY }));
    expect(hasAnalyticsConsent()).toBe(true);
    expect(consentCalls().slice(-1)[0][2]).toMatchObject({ analytics_storage: "granted" });
  });

  it("follows a withdrawal made in another tab", () => {
    initConsent();
    acceptAll();
    localStorage.setItem(CONSENT_STORAGE_KEY, stored({ analytics: false, advertising: false, ts: Date.now() + 5 }));
    window.dispatchEvent(new StorageEvent("storage", { key: CONSENT_STORAGE_KEY }));
    expect(hasAnalyticsConsent()).toBe(false);
  });

  it("falls back to denied when another tab clears storage", () => {
    initConsent();
    acceptAll();
    localStorage.clear();
    window.dispatchEvent(new StorageEvent("storage", { key: null }));
    expect(getConsent()).toBeNull();
    expect(hasAnalyticsConsent()).toBe(false);
  });

  it("ignores unrelated storage keys", () => {
    initConsent();
    acceptAll();
    window.dispatchEvent(new StorageEvent("storage", { key: "something_else" }));
    expect(hasAnalyticsConsent()).toBe(true);
  });
});
