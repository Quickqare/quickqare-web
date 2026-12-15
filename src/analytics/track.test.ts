import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { __resetConsentForTests, acceptAll, initConsent, rejectNonEssential } from "../consent/consent";
import {
  SERVER_SIDE_ONLY_EVENTS,
  __resetPageStateForTests,
  resetPageViewDedupe,
  track,
  trackPageView,
  validateEvent,
} from "./track";

const events = () =>
  (window.dataLayer ?? []).filter(
    (x): x is { event: string } => !!x && !Array.isArray(x) && typeof (x as { event?: unknown }).event === "string",
  );
const tracked = (name: string) => events().filter((e) => e.event === name);

const ITEM = { item_id: "svc_ac_split", item_name: "AC Service (Split)", item_category: "AC", price: 599, quantity: 1 };

beforeEach(() => {
  localStorage.clear();
  window.dataLayer = [];
  __resetConsentForTests();
  resetPageViewDedupe();
  __resetPageStateForTests();
  vi.stubEnv("VITE_ANALYTICS_ENABLED", "true");
  initConsent();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type Rec = Record<string, unknown>;
const isPageSet = (x: unknown) => {
  const d = (x as ArrayLike<unknown>)?.[1];
  return typeof d === "object" && d !== null && "page_title" in d;
};
/** gtag commands pushed as an `arguments` object (the only shape GTM accepts). */
const gtagSets = () =>
  (window.dataLayer ?? []).filter(
    (x) => !!x && typeof x === "object" && !Array.isArray(x) && (x as ArrayLike<unknown>)[0] === "set" && isPageSet(x),
  ) as unknown as Array<ArrayLike<unknown>>;

describe("validation: events", () => {
  it("rejects unknown events", () => {
    expect(validateEvent("totally_made_up", {}).ok).toBe(false);
    expect(validateEvent("toString", {}).ok).toBe(false);
    expect(validateEvent("__proto__", {}).ok).toBe(false);
    expect(validateEvent(42, {}).ok).toBe(false);
  });

  it.each([...SERVER_SIDE_ONLY_EVENTS])("refuses %s in the browser (server-side only)", (name) => {
    const r = validateEvent(name, { transaction_id: "ord_1", value: 1, currency: "INR" });
    expect(r).toMatchObject({ ok: false });
    acceptAll();
    expect(track(name, { value: 1, currency: "INR" })).toBe(false);
    expect(tracked(name)).toHaveLength(0);
  });
});

describe("validation: parameters", () => {
  it("rejects unknown parameters instead of silently passing them through", () => {
    expect(validateEvent("view_cart", { currency: "INR", value: 10, items: [ITEM], foo: 1 }).ok).toBe(false);
    expect(validateEvent("login", { method: "phone_otp", user_id: "abc" }).ok).toBe(false);
  });

  it("cannot override the event name, and never copies prototype keys", () => {
    expect(validateEvent("login", { method: "phone_otp", event: "purchase" }).ok).toBe(false);
    const evil = JSON.parse('{"method":"phone_otp","__proto__":{"event":"purchase"}}');
    expect(validateEvent("login", evil).ok).toBe(false);
    acceptAll();
    track("login", { method: "phone_otp" });
    expect(tracked("login")).toHaveLength(1);
    expect(tracked("purchase")).toHaveLength(0);
  });

  it("enforces types, ranges and enums", () => {
    expect(validateEvent("view_cart", { currency: "INR", value: "10", items: [ITEM] }).ok).toBe(false);
    expect(validateEvent("view_cart", { currency: "INR", value: -1, items: [ITEM] }).ok).toBe(false);
    expect(validateEvent("view_cart", { currency: "INR", value: NaN, items: [ITEM] }).ok).toBe(false);
    expect(validateEvent("view_cart", { currency: "USD", value: 1, items: [ITEM] }).ok).toBe(false);
    expect(validateEvent("login", { method: "email" }).ok).toBe(false);
    expect(validateEvent("slot_selected", { date_bucket: "someday" }).ok).toBe(false);
    expect(validateEvent("add_payment_info", { payment_type: "visa-4111" }).ok).toBe(false);
  });

  it("enforces string lengths", () => {
    expect(validateEvent("view_item", { items: [{ ...ITEM, item_name: "x".repeat(101) }] }).ok).toBe(false);
    expect(validateEvent("view_item", { items: [{ ...ITEM, item_name: "" }] }).ok).toBe(false);
  });

  it("requires currency alongside value, and required params", () => {
    expect(validateEvent("view_cart", { value: 10, items: [ITEM] }).ok).toBe(false);
    expect(validateEvent("add_to_cart", { currency: "INR", value: 10 }).ok).toBe(false);
    expect(validateEvent("pincode_checked", {}).ok).toBe(false);
  });

  it("rejects unsupported nesting and non-plain objects", () => {
    expect(validateEvent("view_cart", { currency: "INR", value: 1, items: [{ ...ITEM, extra: { a: 1 } }] }).ok).toBe(false);
    expect(validateEvent("view_cart", { currency: "INR", value: 1, items: [[ITEM]] }).ok).toBe(false);
    expect(validateEvent("view_cart", { currency: "INR", value: 1, items: { 0: ITEM } }).ok).toBe(false);
    expect(validateEvent("view_cart", { currency: "INR", value: 1, items: [] }).ok).toBe(false);
    expect(validateEvent("login", new Date() as unknown).ok).toBe(false);
    expect(validateEvent("login", ["phone_otp"] as unknown).ok).toBe(false);
  });

  it("keeps legitimate e-commerce parameters intact", () => {
    const r = validateEvent("add_to_cart", { currency: "INR", value: 599, items: [ITEM] });
    expect(r).toMatchObject({ ok: true });
    if (r.ok) expect(r.data).toEqual({ currency: "INR", value: 599, items: [ITEM] });
  });

  it("allows only a 3-digit pincode prefix", () => {
    expect(validateEvent("pincode_checked", { serviceable: true, pincode_prefix: "560", source: "typed" }).ok).toBe(true);
    expect(validateEvent("pincode_checked", { serviceable: true, pincode_prefix: "560001" }).ok).toBe(false);
  });
});

describe("personal information is rejected", () => {
  const bad = ["call me 9876543210", "98765 43210", "+91-98765-43210", "asha@example.com"];
  it.each(bad)("free text %s", (text) => {
    expect(validateEvent("view_item", { items: [{ ...ITEM, item_name: text }] }).ok).toBe(false);
    expect(validateEvent("view_item_list", { item_list_name: text, items: [ITEM] }).ok).toBe(false);
  });

  it("PII-looking keys are unknown parameters", () => {
    for (const key of ["phone", "email", "otp", "address", "lat", "lng", "name", "upi", "token", "user_id"]) {
      expect(validateEvent("login", { method: "phone_otp", [key]: "x" }).ok).toBe(false);
    }
  });

  it("does not mistake a long id for a phone number", () => {
    expect(validateEvent("view_item", { items: [{ ...ITEM, item_id: "65f1c0a9123456789012abcd" }] }).ok).toBe(true);
  });
});

describe("consent gating", () => {
  it("pushes nothing before the visitor consents", () => {
    expect(track("login", { method: "phone_otp" })).toBe(false);
    expect(trackPageView("/", "QuickQare")).toBe(false);
    expect(events()).toHaveLength(0);
  });

  it("pushes after analytics consent", () => {
    acceptAll();
    expect(track("login", { method: "phone_otp" })).toBe(true);
    expect(tracked("login")).toHaveLength(1);
  });

  it("stops pushing once consent is withdrawn", () => {
    acceptAll();
    rejectNonEssential();
    expect(track("login", { method: "phone_otp" })).toBe(false);
  });

  it("does nothing at all when analytics is disabled for the build", () => {
    vi.stubEnv("VITE_ANALYTICS_ENABLED", "false");
    acceptAll();
    expect(track("login", { method: "phone_otp" })).toBe(false);
  });
});

describe("page views", () => {
  beforeEach(() => {
    acceptAll();
  });

  it("sends one page_view_spa with a sanitised path and location", () => {
    expect(trackPageView("/category/ac?pin=560001#x", "AC Service")).toBe(true);
    const [e] = tracked("page_view_spa") as unknown as Record<string, unknown>[];
    expect(e).toMatchObject({ page_path: "/category/ac", page_title: "AC Service", page_sensitive: false });
    expect(String(e.page_location)).toMatch(/\/category\/ac$/);
    expect(String(e.page_location)).not.toMatch(/[?#]/);
  });

  it("does not send a duplicate for the same route (StrictMode, re-render)", () => {
    expect(trackPageView("/category/ac", "t")).toBe(true);
    expect(trackPageView("/category/ac", "t")).toBe(false);
    expect(trackPageView("/category/ac", "t")).toBe(false);
    expect(tracked("page_view_spa")).toHaveLength(1);
  });

  it("sends again on a real route change", () => {
    trackPageView("/", "t");
    trackPageView("/category/ac", "t");
    trackPageView("/", "t");
    expect(tracked("page_view_spa")).toHaveLength(3);
  });

  it("replaces booking ids with :id and flags the page sensitive (only under the explicit sanitised policy)", () => {
    vi.stubEnv("VITE_ANALYTICS_SENSITIVE_ROUTES", "sanitised");
    trackPageView("/bookings/65f1c0a9123456789012abcd", "My booking");
    expect(tracked("page_view_spa")[0]).toMatchObject({ page_path: "/bookings/:id", page_sensitive: true });
  });

  it("sends NOTHING for a sensitive route by default (no view, no gtag set)", () => {
    for (const path of ["/cart", "/bookings", "/bookings/65f1c0a9123456789012abcd", "/profile"]) {
      expect(trackPageView(path, "Private")).toBe(false);
    }
    expect(tracked("page_view_spa")).toHaveLength(0);
    expect(gtagSets()).toHaveLength(0);
    expect(JSON.stringify(window.dataLayer)).not.toMatch(/65f1c0a9|Private/);
  });

  it("measures again on the next public page, and never reports a sensitive page as its referrer", () => {
    trackPageView("/category/ac", "t");
    trackPageView("/bookings/65f1c0a9123456789012abcd", "t");
    trackPageView("/terms", "t");
    const v = tracked("page_view_spa") as unknown as Rec[];
    expect(v).toHaveLength(2);
    expect(String(v[1].page_referrer)).toMatch(/\/category\/ac$/);
    expect(JSON.stringify(window.dataLayer)).not.toMatch(/bookings/);
  });

  it("chains referrers: first page has none, each next page's referrer is the previous sanitised location", () => {
    trackPageView("/", "t");
    trackPageView("/category/ac?x=1", "t");
    trackPageView("/bookings/65f1c0a9123456789012abcd", "t");
    const v = tracked("page_view_spa") as unknown as Record<string, unknown>[];
    expect("page_referrer" in v[0]).toBe(true); // key always present so GTM clears any old value
    expect(v[0].page_referrer).toBeUndefined();
    expect(String(v[1].page_referrer)).toMatch(/\/$/);
    expect(v).toHaveLength(2); // the sensitive third page is not measured at all
    expect(JSON.stringify(v)).not.toMatch(/65f1c0a9|x=1/); // neither id nor query anywhere
  });

  it("every view carries all four page keys, so nothing from the previous view can linger", () => {
    trackPageView("/", "t");
    trackPageView("/privacy-policy", "t");
    for (const e of tracked("page_view_spa") as unknown as Record<string, unknown>[]) {
      for (const k of ["page_location", "page_title", "page_referrer", "page_sensitive", "page_path"]) expect(k in e).toBe(true);
    }
  });

  it("keeps the referrer chain correct for a visitor who consents on their third page", () => {
    rejectNonEssential();
    trackPageView("/", "t");
    trackPageView("/category/ac", "t");
    trackPageView("/privacy-policy", "t");
    expect(tracked("page_view_spa")).toHaveLength(0);
    acceptAll();
    trackPageView("/privacy-policy", "t");
    const [e] = tracked("page_view_spa") as unknown as Record<string, unknown>[];
    expect(String(e.page_referrer)).toMatch(/\/category\/ac$/);
  });

  it("reduces an external landing referrer to its origin", () => {
    vi.spyOn(document, "referrer", "get").mockReturnValue("https://www.google.com/search?q=asha%409876543210&x=1");
    trackPageView("/", "t");
    const [e] = tracked("page_view_spa") as unknown as Record<string, unknown>[];
    expect(e.page_referrer).toBe("https://www.google.com/");
  });

  it("scrubs phone numbers and emails from the title", () => {
    trackPageView("/", "Hi 9876543210 asha@example.com");
    const e = tracked("page_view_spa")[0] as unknown as { page_title: string };
    expect(e.page_title).not.toMatch(/9876543210|@/);
  });

  describe("automatic GA4 events (user_engagement) get the sanitised page context", () => {
    it("pushes a gtag 'set' as an arguments object BEFORE every page view", () => {
      trackPageView("/category/ac?pin=560001&phone=9876543210", "AC 9876543210");
      const dl = window.dataLayer as unknown[];
      const setIdx = dl.findIndex((x) => !Array.isArray(x) && (x as ArrayLike<unknown>)?.[0] === "set" && isPageSet(x));
      const viewIdx = dl.findIndex((x) => (x as { event?: string })?.event === "page_view_spa");
      expect(setIdx).toBeGreaterThanOrEqual(0);
      expect(viewIdx).toBeGreaterThan(setIdx);
      expect(Object.prototype.toString.call(dl[setIdx])).toBe("[object Arguments]");
      const data = (dl[setIdx] as ArrayLike<unknown>)[1] as Rec;
      expect(String(data.page_location)).toMatch(/\/category\/ac$/);
      expect(data.page_title).not.toMatch(/9876543210/);
      expect(JSON.stringify(data)).not.toMatch(/pin=|phone=|[?#]/);
    });

    it("sets an explicit empty referrer when there is none, so GA4 cannot fall back to the raw document.referrer", () => {
      vi.spyOn(document, "referrer", "get").mockReturnValue(window.location.origin + "/bookings/65f1c0a9123456789012abcd?token=SECRET");
      trackPageView("/", "t");
      const [set] = gtagSets();
      expect((set[1] as Rec).page_referrer).toBe("");
      expect(JSON.stringify(window.dataLayer)).not.toMatch(/SECRET|65f1c0a9/);
    });

    it("sets nothing without consent", () => {
      rejectNonEssential();
      trackPageView("/", "t");
      expect(gtagSets()).toHaveLength(0);
    });
  });

  describe("late-consent referrer (P2D-13)", () => {
    const referrerOf = (i = 0) => (tracked("page_view_spa") as unknown as Rec[])[i]?.page_referrer;
    const location_ = () => window.location.origin;

    it("a direct visit that accepts consent late has NO referrer", () => {
      rejectNonEssential();
      trackPageView("/terms", "t"); // landed, banner shown, not yet accepted
      acceptAll();
      trackPageView("/terms", "t");
      expect(tracked("page_view_spa")).toHaveLength(1);
      expect(referrerOf()).toBeUndefined();
    });

    it("never reports the page as its own referrer (browser reports the same page after a reload)", () => {
      vi.spyOn(document, "referrer", "get").mockReturnValue(location_() + "/terms");
      rejectNonEssential();
      trackPageView("/terms", "t");
      acceptAll();
      trackPageView("/terms", "t");
      expect(referrerOf()).toBeUndefined();
      expect(gtagSets()[gtagSets().length - 1][1]).toMatchObject({ page_referrer: "" });
    });

    it("also ignores a self-referrer that differs only by query string or an id-looking segment", () => {
      vi.spyOn(document, "referrer", "get").mockReturnValue(location_() + "/terms?utm_source=x");
      trackPageView("/terms", "t");
      expect(referrerOf()).toBeUndefined();
    });

    it("keeps a legitimate internal referrer (a different page) after late consent", () => {
      vi.spyOn(document, "referrer", "get").mockReturnValue(location_() + "/category/ac?x=1");
      rejectNonEssential();
      trackPageView("/terms", "t");
      acceptAll();
      trackPageView("/terms", "t");
      expect(referrerOf()).toBe(location_() + "/category/ac");
    });

    it("keeps an external referrer (origin only) after late consent", () => {
      vi.spyOn(document, "referrer", "get").mockReturnValue("https://www.google.com/search?q=ac+repair&gclid=abc");
      rejectNonEssential();
      trackPageView("/", "t");
      acceptAll();
      trackPageView("/", "t");
      expect(referrerOf()).toBe("https://www.google.com/");
    });

    it("SPA navigation before consent: the page the visitor came from is the referrer, never the current page", () => {
      rejectNonEssential();
      trackPageView("/", "t");
      trackPageView("/terms", "t");
      acceptAll();
      trackPageView("/terms", "t");
      expect(referrerOf()).toBe(location_() + "/");
    });

    it("an internal referrer that is a sensitive page is dropped (not revealed)", () => {
      vi.spyOn(document, "referrer", "get").mockReturnValue(location_() + "/bookings/65f1c0a9123456789012abcd");
      trackPageView("/", "t");
      expect(referrerOf()).toBeUndefined();
    });

    it("re-accepting after a withdrawal in the same page load re-sends one view with the original referrer chain", () => {
      trackPageView("/", "t");
      trackPageView("/terms", "t");
      rejectNonEssential();
      resetPageViewDedupe();
      acceptAll();
      trackPageView("/terms", "t");
      const v = tracked("page_view_spa") as unknown as Rec[];
      expect(v).toHaveLength(3);
      expect(v[2].page_referrer).toBe(location_() + "/");
    });
  });
});
