import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CONSENT_STORAGE_KEY,
  __resetConsentForTests,
  acceptAll,
  initConsent,
  rejectNonEssential,
  saveConsent,
} from "../consent/consent";
import {
  __resetVendorsForTests,
  applyMeasurementGate,
  clearAnalyticsCookies,
  cookieDomainCandidates,
  initAnalytics,
  pageReloader,
  syncVendorsForRoute,
} from "./vendors";
import { __resetActivityForTests, beginCritical } from "./activity";
import { GA_MEASUREMENT_ID } from "./config";
import { getGtmId } from "./config";

const gtmScripts = () => document.querySelectorAll("script[data-qq-gtm]");

beforeEach(() => {
  localStorage.clear();
  document.head.innerHTML = "";
  window.dataLayer = [];
  __resetConsentForTests();
  __resetVendorsForTests();
  __resetActivityForTests();
  window.history.replaceState(null, "", "/");
  delete (window as unknown as Record<string, unknown>)[`ga-disable-${GA_MEASUREMENT_ID}`];
  vi.stubEnv("VITE_ANALYTICS_ENABLED", "true");
  vi.spyOn(pageReloader, "reload").mockImplementation(() => {}); // jsdom cannot reload
});
afterEach(() => {
  vi.unstubAllEnvs();
  delete (window as unknown as { clarity?: unknown }).clarity;
});

describe("GTM loading", () => {
  it("does not request GTM before consent", () => {
    initConsent();
    initAnalytics();
    expect(gtmScripts()).toHaveLength(0);
  });

  it("does not request GTM after a rejection", () => {
    initConsent();
    initAnalytics();
    rejectNonEssential();
    expect(gtmScripts()).toHaveLength(0);
  });

  it("does not load GTM for advertising-only consent, then loads it when analytics is granted", () => {
    initConsent();
    initAnalytics();
    saveConsent({ analytics: false, advertising: true });
    expect(gtmScripts()).toHaveLength(0);
    saveConsent({ analytics: true, advertising: true });
    expect(gtmScripts()).toHaveLength(1);
  });

  it("loads exactly the verified container, once, after consent", () => {
    initConsent();
    initAnalytics();
    acceptAll();
    acceptAll();
    saveConsent({ analytics: true, advertising: false });
    expect(gtmScripts()).toHaveLength(1);
    expect(gtmScripts()[0].getAttribute("src")).toBe("https://www.googletagmanager.com/gtm.js?id=GTM-P8PMLQMK");
  });

  it("loads for a returning visitor with a saved choice, after the consent default", () => {
    const now = Date.now();
    localStorage.setItem(
      CONSENT_STORAGE_KEY,
      JSON.stringify({ v: 1, analytics: true, advertising: false, ts: now, exp: now + 86_400_000 }),
    );
    initConsent();
    initAnalytics();
    expect(gtmScripts()).toHaveLength(1);
    const dl = window.dataLayer as unknown[];
    const consentDefault = dl.findIndex(
      (x) => (x as ArrayLike<unknown>)?.[0] === "consent" && (x as ArrayLike<unknown>)[1] === "default",
    );
    const gtmStart = dl.findIndex((x) => (x as { event?: string })?.event === "gtm.js");
    expect(consentDefault).toBeGreaterThanOrEqual(0);
    expect(gtmStart).toBeGreaterThan(consentDefault);
  });

  it("is inert when analytics is disabled for the build", () => {
    vi.stubEnv("VITE_ANALYTICS_ENABLED", "false");
    initConsent();
    initAnalytics();
    acceptAll();
    expect(gtmScripts()).toHaveLength(0);
  });

  it("refuses the auto-created container and malformed ids", () => {
    vi.stubEnv("VITE_GTM_ID", "GTM-MNV6NKTQ");
    expect(getGtmId()).toBeNull();
    vi.stubEnv("VITE_GTM_ID", "x'><script>");
    expect(getGtmId()).toBeNull();
    vi.stubEnv("VITE_GTM_ID", "");
    expect(getGtmId()).toBe("GTM-P8PMLQMK");
  });
});

describe("withdrawal", () => {
  it("clears analytics cookies and leaves unrelated cookies alone", () => {
    document.cookie = "_ga=1; path=/";
    document.cookie = "_ga_94PTJWTMBP=1; path=/";
    document.cookie = "_clck=1; path=/";
    document.cookie = "session_pref=keep; path=/";
    clearAnalyticsCookies();
    expect(document.cookie).not.toMatch(/_ga|_clck/);
    expect(document.cookie).toMatch(/session_pref=keep/);
  });

  it("clears cookies when consent is withdrawn", () => {
    initConsent();
    initAnalytics();
    acceptAll();
    document.cookie = "_ga=1; path=/";
    rejectNonEssential();
    expect(document.cookie).not.toMatch(/_ga=/);
  });

  it("uses consentv2 (both keys) for grants and withdrawals — never the deprecated consent call", () => {
    const clarity = vi.fn();
    (window as unknown as { clarity: unknown }).clarity = clarity;
    initConsent();
    initAnalytics();
    acceptAll();
    // GA4-only rollout: "accept" never grants ad storage.
    expect(clarity).toHaveBeenLastCalledWith("consentv2", { ad_Storage: "denied", analytics_Storage: "granted" });
    saveConsent({ analytics: true, advertising: false });
    expect(clarity).toHaveBeenLastCalledWith("consentv2", { ad_Storage: "denied", analytics_Storage: "granted" });
    rejectNonEssential();
    expect(clarity).toHaveBeenLastCalledWith("consentv2", { ad_Storage: "denied", analytics_Storage: "denied" });
    expect(clarity.mock.calls.every((c) => c[0] === "consentv2")).toBe(true);
  });

  it("does nothing if Clarity has not loaded (it will read Consent Mode itself)", () => {
    initConsent();
    initAnalytics();
    expect(() => acceptAll()).not.toThrow();
  });

  describe("withdrawal reload (the only reliable way to stop Clarity)", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("reloads this tab shortly after the visitor withdraws here", () => {
      const reload = vi.spyOn(pageReloader, "reload").mockImplementation(() => {});
      initConsent();
      initAnalytics();
      acceptAll();
      rejectNonEssential();
      expect(reload).not.toHaveBeenCalled();
      vi.advanceTimersByTime(400);
      expect(reload).toHaveBeenCalledTimes(1);
    });

    it("does not reload when nothing was ever loaded (rejecting on a first visit)", () => {
      const reload = vi.spyOn(pageReloader, "reload").mockImplementation(() => {});
      initConsent();
      initAnalytics();
      rejectNonEssential();
      vi.advanceTimersByTime(1000);
      expect(reload).not.toHaveBeenCalled();
    });

    it("does not reload for an advertising-only change that never loaded GTM", () => {
      const reload = vi.spyOn(pageReloader, "reload").mockImplementation(() => {});
      initConsent();
      initAnalytics();
      saveConsent({ analytics: false, advertising: true });
      saveConsent({ analytics: false, advertising: false });
      vi.advanceTimersByTime(1000);
      expect(reload).not.toHaveBeenCalled();
    });

    const withdrawInOtherTab = () => {
      const now = Date.now();
      localStorage.setItem(
        CONSENT_STORAGE_KEY,
        JSON.stringify({ v: 1, analytics: false, advertising: false, ts: now + 10, exp: now + 86_400_000 }),
      );
      window.dispatchEvent(new StorageEvent("storage", { key: CONSENT_STORAGE_KEY }));
    };
    const gaOff = () => (window as unknown as Record<string, unknown>)[`ga-disable-${GA_MEASUREMENT_ID}`];

    it("another tab withdrew: measurement stops AT ONCE and the idle tab reloads promptly", () => {
      const reload = vi.spyOn(pageReloader, "reload").mockImplementation(() => {});
      initConsent();
      initAnalytics();
      acceptAll();
      expect(gaOff()).toBe(false);
      document.cookie = "_ga=1; path=/";
      withdrawInOtherTab();
      expect(gaOff()).toBe(true); // synchronous: no GA hit can leave after this line
      expect(document.cookie).not.toMatch(/_ga=/);
      vi.advanceTimersByTime(50);
      expect(reload).toHaveBeenCalledTimes(1);
    });

    it("another tab withdrew while a booking/payment is open: stops measuring, does NOT reload until it ends", () => {
      const reload = vi.spyOn(pageReloader, "reload").mockImplementation(() => {});
      initConsent();
      initAnalytics();
      acceptAll();
      const endPayment = beginCritical(); // e.g. Razorpay sheet / booking form open
      withdrawInOtherTab();
      expect(gaOff()).toBe(true);
      vi.advanceTimersByTime(60_000);
      expect(reload).not.toHaveBeenCalled();
      endPayment();
      expect(reload).toHaveBeenCalledTimes(1);
    });

    it("a deferred reload is cancelled if the visitor grants consent again first", () => {
      const reload = vi.spyOn(pageReloader, "reload").mockImplementation(() => {});
      initConsent();
      initAnalytics();
      acceptAll();
      const end = beginCritical();
      withdrawInOtherTab();
      acceptAll(); // re-granted (here or elsewhere) before the payment finished
      expect(gaOff()).toBe(false);
      end();
      vi.advanceTimersByTime(1000);
      expect(reload).not.toHaveBeenCalled();
    });

    it("local withdrawal also waits for an open payment", () => {
      const reload = vi.spyOn(pageReloader, "reload").mockImplementation(() => {});
      initConsent();
      initAnalytics();
      acceptAll();
      const end = beginCritical();
      rejectNonEssential();
      vi.advanceTimersByTime(1000);
      expect(reload).not.toHaveBeenCalled();
      end();
      expect(reload).toHaveBeenCalledTimes(1);
    });
  });
});

describe("measurement gate (GA4 automatic events)", () => {
  const gaOff = () => (window as unknown as Record<string, unknown>)[`ga-disable-${GA_MEASUREMENT_ID}`];

  it("is off without consent and on with it, on a public route", () => {
    initConsent();
    initAnalytics();
    expect(gaOff()).toBe(true);
    acceptAll();
    expect(gaOff()).toBe(false);
  });

  it.each(["/cart", "/bookings", "/bookings/65f1c0aabbccddeeff001122", "/profile", "/complaints", "/referral", "/delete-account", "/register-professional", "/%42ookings/abc", "//bookings/x", "/CART/"])(
    "GA stays off on sensitive route %s even with consent",
    (path) => {
      initConsent();
      initAnalytics();
      acceptAll();
      applyMeasurementGate(path);
      expect(gaOff()).toBe(true);
    },
  );

  it("turns back on when the visitor returns to a public page", () => {
    initConsent();
    initAnalytics();
    acceptAll();
    syncVendorsForRoute("/bookings/abc");
    expect(gaOff()).toBe(true);
    syncVendorsForRoute("/terms");
    expect(gaOff()).toBe(false);
  });

  it("switches off BEFORE a client-side navigation to a sensitive route lands (pushState)", () => {
    let seenInsideNavigation: unknown = "unset";
    const real = window.history.pushState;
    // Installed BEFORE initAnalytics, so it is the "real" pushState the wrapper calls: it records
    // the flag at the moment the URL would change.
    window.history.pushState = function (this: History, ...a: Parameters<History["pushState"]>) {
      seenInsideNavigation = gaOff();
      return real.apply(this, a);
    };
    initConsent();
    initAnalytics();
    acceptAll();
    expect(gaOff()).toBe(false);
    window.history.pushState(null, "", "/bookings/65f1c0aabbccddeeff001122");
    __resetVendorsForTests(); // restores the wrapper's original (our probe)
    window.history.pushState = real;
    expect(seenInsideNavigation).toBe(true);
    expect(gaOff()).toBe(true);
  });

  it("never loads GTM on a deep link to a sensitive route, but loads it once a public page is reached", () => {
    window.history.replaceState(null, "", "/bookings/65f1c0aabbccddeeff001122");
    initConsent();
    initAnalytics();
    acceptAll();
    expect(gtmScripts()).toHaveLength(0);
    syncVendorsForRoute("/bookings/65f1c0aabbccddeeff001122");
    expect(gtmScripts()).toHaveLength(0);
    window.history.pushState(null, "", "/terms");
    syncVendorsForRoute("/terms");
    expect(gtmScripts()).toHaveLength(1);
  });

  it('measures sensitive routes only under the explicit "sanitised" policy', () => {
    vi.stubEnv("VITE_ANALYTICS_SENSITIVE_ROUTES", "sanitised");
    initConsent();
    initAnalytics();
    acceptAll();
    applyMeasurementGate("/bookings/abc");
    expect(gaOff()).toBe(false);
  });
});

describe("cookie cleanup (host-only and domain-level)", () => {
  it("tries host-only, the host, and every parent domain (e.g. .quickqare.in)", () => {
    expect(cookieDomainCandidates("www.quickqare.in")).toEqual([null, "www.quickqare.in", ".www.quickqare.in", ".quickqare.in"]);
    expect(cookieDomainCandidates("quickqare.in")).toEqual([null, "quickqare.in", ".quickqare.in"]);
    expect(cookieDomainCandidates("localhost")).toEqual([null, "localhost"]);
    expect(cookieDomainCandidates("127.0.0.1")).toEqual([null]);
  });

  it("never touches auth/payment-looking cookies or third-party vendor names", () => {
    for (const n of ["token", "refreshToken", "qq_session", "rzp_unified_session_id", "rzp_device_id", "MUID", "SM", "MR", "CLID", "SRM_B", "ANONCHK"]) {
      document.cookie = `${n}=keep; path=/`;
    }
    document.cookie = "_ga=1; path=/";
    document.cookie = "_ga_94PTJWTMBP=1; path=/";
    document.cookie = "_gid=1; path=/";
    document.cookie = "_gcl_au=1; path=/";
    document.cookie = "_clsk=1; path=/";
    const cleared = clearAnalyticsCookies();
    expect(cleared.sort()).toEqual(["_clsk", "_ga", "_ga_94PTJWTMBP", "_gcl_au", "_gid"]);
    for (const n of ["token", "refreshToken", "qq_session", "rzp_unified_session_id", "rzp_device_id", "MUID", "SM", "MR", "CLID", "SRM_B", "ANONCHK"]) {
      expect(document.cookie).toContain(`${n}=keep`);
      document.cookie = `${n}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
    }
  });

  it("sweeps leftover analytics cookies at startup when there is no consent", () => {
    document.cookie = "_ga=1; path=/";
    initConsent();
    initAnalytics();
    expect(document.cookie).not.toMatch(/_ga=/);
  });
});
