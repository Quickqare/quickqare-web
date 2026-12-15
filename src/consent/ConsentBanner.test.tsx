import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ConsentBanner from "./ConsentBanner";
import AnalyticsRouteTracker from "../analytics/AnalyticsRouteTracker";
import { __resetPageStateForTests, resetPageViewDedupe } from "../analytics/track";
import {
  CONSENT_STORAGE_KEY,
  __resetConsentForTests,
  getConsent,
  hasAnalyticsConsent,
  initConsent,
  openConsentPreferences,
} from "./consent";

const banner = () => screen.queryByTestId("consent-banner");
const mount = (ui = <ConsentBanner />) => render(<MemoryRouter>{ui}</MemoryRouter>);
const pageViews = () => (window.dataLayer ?? []).filter((x) => (x as { event?: string })?.event === "page_view_spa");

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
  cleanup();
  vi.unstubAllEnvs();
});

describe("ConsentBanner", () => {
  it("shows on first visit and offers equal Accept / Reject plus Manage", () => {
    mount();
    expect(banner()).not.toBeNull();
    expect(screen.getByRole("dialog", { name: /privacy choices/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Accept analytics" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reject non-essential" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Manage preferences" })).toBeTruthy();
  });

  it("is not rendered at all when analytics is disabled for the build", () => {
    vi.stubEnv("VITE_ANALYTICS_ENABLED", "false");
    mount();
    expect(banner()).toBeNull();
  });

  it("is not modal and does not trap the page", () => {
    mount();
    expect(screen.getByRole("dialog").getAttribute("aria-modal")).toBe("false");
  });

  it("Accept analytics grants, persists, and hides", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Accept analytics" }));
    expect(hasAnalyticsConsent()).toBe(true);
    expect(banner()).toBeNull();
    expect(JSON.parse(localStorage.getItem(CONSENT_STORAGE_KEY)!).advertising).toBe(false); // no advertising choice exists in the GA4-only rollout
  });

  it("offers no advertising option and says no advertising cookies are used", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Manage preferences" }));
    expect(screen.getAllByRole("checkbox")).toHaveLength(2); // essential + analytics
    expect(screen.queryByText(/Advertising/)).toBeNull();
    expect(banner()!.textContent).toMatch(/do not use advertising/i);
  });

  it("Reject non-essential denies and hides", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Reject non-essential" }));
    expect(hasAnalyticsConsent()).toBe(false);
    expect(getConsent()).not.toBeNull();
    expect(banner()).toBeNull();
  });

  it("Manage → toggle only analytics → Save", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Manage preferences" }));
    const [essential, analytics] = screen.getAllByRole("checkbox") as HTMLInputElement[];
    expect(essential.checked && essential.disabled).toBe(true);
    expect(analytics.checked).toBe(false);
    fireEvent.click(analytics);
    fireEvent.click(screen.getByRole("button", { name: "Save preferences" }));
    expect(getConsent()).toMatchObject({ analytics: true, advertising: false });
    expect(banner()).toBeNull();
  });

  it("stays hidden for a returning visitor and reopens from the footer link with current choices", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Accept analytics" }));
    act(() => openConsentPreferences());
    expect(banner()).not.toBeNull();
    const [, analytics] = screen.getAllByRole("checkbox") as HTMLInputElement[];
    expect(analytics.checked).toBe(true);
  });

  it("withdraws consent from the reopened panel", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Accept analytics" }));
    act(() => openConsentPreferences());
    fireEvent.click(screen.getByRole("button", { name: "Reject non-essential" }));
    expect(hasAnalyticsConsent()).toBe(false);
    expect(banner()).toBeNull();
  });

  it("reopening shows the saved choice, not a stale draft", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Manage preferences" }));
    fireEvent.click(screen.getAllByRole("checkbox")[1]); // tick analytics, don't save
    fireEvent.click(screen.getByRole("button", { name: "Reject non-essential" }));
    act(() => openConsentPreferences());
    expect((screen.getAllByRole("checkbox")[1] as HTMLInputElement).checked).toBe(false);
  });

  it("Escape closes a reopened panel without changing the choice; focus moves in", () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Accept analytics" }));
    act(() => openConsentPreferences());
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: /privacy choices/i }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(banner()).toBeNull();
    expect(hasAnalyticsConsent()).toBe(true);
  });

  it("Escape does not dismiss the first-visit banner (no implied choice)", () => {
    mount();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(banner()).not.toBeNull();
  });

  it("follows a decision made in another tab", () => {
    mount();
    expect(banner()).not.toBeNull();
    const now = Date.now();
    localStorage.setItem(
      CONSENT_STORAGE_KEY,
      JSON.stringify({ v: 1, analytics: true, advertising: false, ts: now, exp: now + 86_400_000 }),
    );
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: CONSENT_STORAGE_KEY }));
    });
    expect(banner()).toBeNull();
  });

  it("registers window.qqOpenConsent and removes it, and the listener, on unmount", () => {
    const { unmount } = mount();
    expect(typeof window.qqOpenConsent).toBe("function");
    unmount();
    expect(window.qqOpenConsent).toBeUndefined();
    expect(() => act(() => openConsentPreferences())).not.toThrow();
  });

  it("uses touch-sized controls and stacks on narrow screens", () => {
    mount();
    for (const b of screen.getAllByRole("button")) expect(b.className).toMatch(/min-h-\[44px\]/);
    const row = screen.getByRole("button", { name: "Accept analytics" }).parentElement!;
    expect(row.className).toMatch(/flex-col/);
    expect(row.className).toMatch(/sm:flex-row/);
    // Sits below modals (z-50) so it can never cover the booking/login sheets.
    expect(banner()!.parentElement!.className).toMatch(/z-\[45\]/);
  });
});

describe("page-view tracking with consent", () => {
  it("sends nothing before consent, one view after Accept, and no duplicate on re-render", () => {
    const tree = (
      <MemoryRouter>
        <AnalyticsRouteTracker />
        <ConsentBanner />
      </MemoryRouter>
    );
    const { rerender } = render(tree);
    expect(pageViews()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Accept analytics" }));
    expect(pageViews()).toHaveLength(1);
    rerender(tree);
    expect(pageViews()).toHaveLength(1);
  });

  it("sends nothing after Reject", () => {
    render(
      <MemoryRouter>
        <AnalyticsRouteTracker />
        <ConsentBanner />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Reject non-essential" }));
    expect(pageViews()).toHaveLength(0);
  });
});
