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
afterEach(() => vi.unstubAllEnvs());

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

  it("replaces booking ids with :id and flags the page sensitive", () => {
    trackPageView("/bookings/65f1c0a9123456789012abcd", "My booking");
    expect(tracked("page_view_spa")[0]).toMatchObject({ page_path: "/bookings/:id", page_sensitive: true });
  });

  it("chains referrers: first page has none, each next page's referrer is the previous sanitised location", () => {
    trackPageView("/", "t");
    trackPageView("/category/ac?x=1", "t");
    trackPageView("/bookings/65f1c0a9123456789012abcd", "t");
    const v = tracked("page_view_spa") as unknown as Record<string, unknown>[];
    expect("page_referrer" in v[0]).toBe(true); // key always present so GTM clears any old value
    expect(v[0].page_referrer).toBeUndefined();
    expect(String(v[1].page_referrer)).toMatch(/\/$/);
    expect(String(v[2].page_referrer)).toMatch(/\/category\/ac$/);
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
});
