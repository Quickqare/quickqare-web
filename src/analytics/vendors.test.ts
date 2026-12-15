import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CONSENT_STORAGE_KEY,
  __resetConsentForTests,
  acceptAll,
  initConsent,
  rejectNonEssential,
  saveConsent,
} from "../consent/consent";
import { __resetVendorsForTests, clearAnalyticsCookies, initAnalytics } from "./vendors";
import { getGtmId } from "./config";

const gtmScripts = () => document.querySelectorAll("script[data-qq-gtm]");

beforeEach(() => {
  localStorage.clear();
  document.head.innerHTML = "";
  window.dataLayer = [];
  __resetConsentForTests();
  __resetVendorsForTests();
  vi.stubEnv("VITE_ANALYTICS_ENABLED", "true");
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

  it("tells Clarity to stop when analytics is withdrawn, and grants when allowed", () => {
    const clarity = vi.fn();
    (window as unknown as { clarity: unknown }).clarity = clarity;
    initConsent();
    initAnalytics();
    acceptAll();
    expect(clarity).toHaveBeenLastCalledWith("consentv2", { ad_Storage: "granted", analytics_Storage: "granted" });
    rejectNonEssential();
    expect(clarity).toHaveBeenLastCalledWith("consent", false);
  });
});
