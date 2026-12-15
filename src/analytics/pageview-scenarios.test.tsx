import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import AnalyticsRouteTracker from "./AnalyticsRouteTracker";
import ConsentBanner from "../consent/ConsentBanner";
import {
  __resetConsentForTests,
  acceptAll,
  initConsent,
  openConsentPreferences,
  saveConsent,
} from "../consent/consent";
import { __resetPageStateForTests } from "./track";
import { __resetVendorsForTests, initAnalytics, pageReloader } from "./vendors";

// The first-page-view scenarios from the Phase 2B.3 brief, run through the real
// tracker + banner + vendor wiring (only the browser is simulated).

type PV = Record<string, unknown>;
const views = (): PV[] => (window.dataLayer ?? []).filter((x) => (x as PV)?.event === "page_view_spa") as PV[];
const gtm = () => document.querySelectorAll("script[data-qq-gtm]").length;

function Nav() {
  const nav = useNavigate();
  return (
    <>
      <button onClick={() => nav("/category/ac")}>go-ac</button>
      <button onClick={() => nav("/privacy-policy")}>go-privacy</button>
      <button onClick={() => nav("/cart")}>go-cart</button>
      <button onClick={() => nav("/bookings/65f1c0aabbccddeeff001122")}>go-booking</button>
      <button onClick={() => nav(-1)}>back</button>
      <button onClick={() => nav(1)}>forward</button>
    </>
  );
}
const tree = (entry = "/") => (
  <MemoryRouter initialEntries={[entry]}>
    <AnalyticsRouteTracker />
    <ConsentBanner />
    <Nav />
  </MemoryRouter>
);
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

/** Everything a real page load resets. */
function freshPageLoad() {
  cleanup();
  document.head.innerHTML = "";
  window.dataLayer = [];
  __resetConsentForTests();
  __resetPageStateForTests();
  __resetVendorsForTests();
  initConsent();
  initAnalytics();
}

beforeEach(() => {
  localStorage.clear();
  vi.stubEnv("VITE_ANALYTICS_ENABLED", "true");
  vi.spyOn(pageReloader, "reload").mockImplementation(() => {});
  freshPageLoad();
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("first page view", () => {
  it("1. first visit, no stored consent: nothing is sent and GTM is not loaded", () => {
    render(tree());
    expect(views()).toHaveLength(0);
    expect(gtm()).toBe(0);
  });

  it("2. first visit then Accept: exactly one view, for the page the visitor is on", () => {
    render(tree("/category/ac"));
    click("Accept analytics");
    expect(views()).toHaveLength(1);
    expect(views()[0]).toMatchObject({ page_path: "/category/ac" });
    expect(gtm()).toBe(1);
  });

  it("3. first visit then Reject: nothing, ever", () => {
    render(tree());
    click("Reject non-essential");
    click("go-ac");
    expect(views()).toHaveLength(0);
    expect(gtm()).toBe(0);
  });

  it("4. advertising-only, then analytics: no view and no GTM until analytics, then exactly one", () => {
    render(tree());
    act(() => {
      saveConsent({ analytics: false, advertising: true });
    });
    expect(views()).toHaveLength(0);
    expect(gtm()).toBe(0);
    act(() => {
      saveConsent({ analytics: true, advertising: true });
    });
    expect(views()).toHaveLength(1);
    expect(gtm()).toBe(1);
  });

  it("5. returning visitor with saved analytics consent: one view on load, GTM after the consent default", () => {
    saveConsent({ analytics: true, advertising: false });
    freshPageLoad(); // the stored choice survives; everything else is new
    render(tree("/privacy-policy"));
    expect(views()).toHaveLength(1);
    expect(gtm()).toBe(1);
    const dl = window.dataLayer as unknown[];
    const idx = (pred: (x: unknown) => boolean) => dl.findIndex(pred);
    const def = idx((x) => (x as ArrayLike<unknown>)?.[0] === "consent" && (x as ArrayLike<unknown>)[1] === "default");
    const start = idx((x) => (x as PV)?.event === "gtm.js");
    const view = idx((x) => (x as PV)?.event === "page_view_spa");
    expect(def).toBeLessThan(start);
    expect(start).toBeLessThan(view);
  });

  it("6. browser refresh: still exactly one view per load, not two", () => {
    render(tree("/category/ac"));
    click("Accept analytics");
    expect(views()).toHaveLength(1);
    freshPageLoad();
    render(tree("/category/ac"));
    expect(views()).toHaveLength(1);
  });
});

describe("navigation", () => {
  beforeEach(() => {
    render(tree());
    click("Accept analytics");
  });

  it("7. SPA navigation: one view per route, referrer = previous page", () => {
    click("go-ac");
    click("go-privacy");
    const v = views();
    expect(v.map((e) => e.page_path)).toEqual(["/", "/category/ac", "/privacy-policy"]);
    expect(v[1].page_referrer).toBe(v[0].page_location);
    expect(v[2].page_referrer).toBe(v[1].page_location);
  });

  it("8. back and forward: one view per move, no duplicates, correct referrers", () => {
    click("go-ac");
    click("go-privacy");
    click("back");
    click("back");
    click("forward");
    expect(views().map((e) => e.page_path)).toEqual(["/", "/category/ac", "/privacy-policy", "/category/ac", "/", "/category/ac"]);
    const v = views();
    expect(v[3].page_referrer).toBe(v[2].page_location);
    expect(v[4].page_referrer).toBe(v[3].page_location);
  });

  it("re-rendering or opening Cookie settings does not add a view", () => {
    act(() => openConsentPreferences());
    fireEvent.keyDown(document, { key: "Escape" });
    expect(views()).toHaveLength(1);
  });
});

describe("withdrawal and re-acceptance", () => {
  it("9. withdraw reloads the tab; after the reload nothing loads; re-accepting sends one view", () => {
    vi.useFakeTimers();
    render(tree("/category/ac"));
    click("Accept analytics");
    expect(views()).toHaveLength(1);
    expect(gtm()).toBe(1);

    act(() => openConsentPreferences());
    click("Reject non-essential");
    vi.advanceTimersByTime(300);
    expect(pageReloader.reload).toHaveBeenCalledTimes(1); // Clarity cannot be stopped any other way

    // ...the reload happens: GTM is not loaded, no view is sent...
    freshPageLoad();
    render(tree("/category/ac"));
    expect(gtm()).toBe(0);
    expect(views()).toHaveLength(0);

    // ...and accepting again produces exactly one view for the current page.
    act(() => {
      acceptAll();
    });
    expect(views()).toHaveLength(1);
    expect(gtm()).toBe(1);
  });

  it("withdraw then re-accept WITHOUT a reload (e.g. reload blocked) still sends one view, not two", () => {
    vi.useFakeTimers();
    render(tree("/category/ac"));
    click("Accept analytics");
    act(() => openConsentPreferences());
    click("Reject non-essential");
    act(() => {
      acceptAll();
    });
    expect(views()).toHaveLength(2); // the original + one after re-consent
  });

  const withdrawElsewhere = () => {
    const now = Date.now();
    localStorage.setItem("qq_consent_v1", JSON.stringify({ v: 1, analytics: false, advertising: false, ts: now + 10, exp: now + 86_400_000 }));
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "qq_consent_v1" }));
    });
  };

  it("a withdrawal in another tab stops measurement at once and reloads this idle tab promptly", () => {
    vi.useFakeTimers();
    render(tree());
    click("Accept analytics");
    withdrawElsewhere();
    click("go-ac"); // navigating immediately afterwards must not be measured
    expect(views()).toHaveLength(1);
    vi.advanceTimersByTime(100);
    expect(pageReloader.reload).toHaveBeenCalledTimes(1);
    expect(views()).toHaveLength(1);
  });

  it("a withdrawal in another tab never reloads a tab with an open booking/payment until it finishes", async () => {
    vi.useFakeTimers();
    const { beginCritical } = await import("./activity");
    render(tree());
    click("Accept analytics");
    const done = beginCritical();
    withdrawElsewhere();
    click("go-ac");
    vi.advanceTimersByTime(120_000);
    expect(pageReloader.reload).not.toHaveBeenCalled();
    expect(views()).toHaveLength(1); // still not measuring
    done();
    expect(pageReloader.reload).toHaveBeenCalledTimes(1);
  });

  it("sensitive routes are not measured; measurement resumes on the next public page without a reload", () => {
    const gaOff = () => (window as unknown as Record<string, unknown>)["ga-disable-G-94PTJWTMBP"];
    render(tree("/"));
    click("Accept analytics");
    expect(views()).toHaveLength(1);
    expect(gaOff()).toBe(false);
    click("go-cart");
    expect(views()).toHaveLength(1);
    expect(gaOff()).toBe(true);
    click("go-booking");
    expect(views()).toHaveLength(1);
    expect(gaOff()).toBe(true);
    expect(JSON.stringify(window.dataLayer)).not.toMatch(/65f1c0aa|cart/);
    click("go-privacy");
    expect(views()).toHaveLength(2);
    expect(gaOff()).toBe(false);
    expect(views()[1]).toMatchObject({ page_path: "/privacy-policy", page_sensitive: false });
    expect(String(views()[1].page_referrer)).toMatch(/\/$/); // the last MEASURED page, not /bookings/:id
    expect(pageReloader.reload).not.toHaveBeenCalled();
  });
});
