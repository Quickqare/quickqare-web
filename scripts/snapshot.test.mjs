// The build-time snapshot must be PUBLIC data only: no credentials of any kind may be sent with it, so nothing
// authenticated can ever be fetched, embedded into public HTML or cached publicly.
import { afterEach, describe, expect, it, vi } from "vitest";
import { __setRetryDelay, loadSnapshot } from "./lib/snapshot.mjs";

__setRetryDelay(0);

afterEach(() => vi.unstubAllGlobals());

describe("snapshot requests", () => {
  it("send no Authorization, Cookie or credentials, use only GET, and only target the public endpoints", async () => {
    const calls = [];
    vi.stubGlobal("fetch", async (url, init = {}) => {
      calls.push({ url: String(url), init });
      return { ok: false, status: 503, json: async () => ({}) }; // every endpoint "down" → incomplete snapshot, nothing cached
    });
    const { snap } = await loadSnapshot({ API: "https://api.example.test", OFFLINE: false, ALLOW_CACHE: false });
    expect(calls.length).toBeGreaterThanOrEqual(6);
    for (const { url, init } of calls) {
      expect(url).toMatch(/^https:\/\/api\.example\.test\/api\/(services\?includeInactive=true|app-config|policies\/(privacy|terms|refund|anti_discrimination))$/);
      expect((init.method ?? "GET").toUpperCase()).toBe("GET");
      expect(init.credentials).toBeUndefined();
      const headers = Object.keys(init.headers ?? {}).map((h) => h.toLowerCase());
      expect(headers.filter((h) => h !== "accept")).toEqual([]);
    }
    expect(snap.services).toBeNull();
    expect(snap.appConfig).toBeNull();
  });

  it("copies only the public part of app-config into the snapshot (no pricing, payment keys or emergency flags)", async () => {
    vi.stubGlobal("fetch", async (url) => ({
      ok: true,
      status: 200,
      json: async () =>
        String(url).includes("app-config")
          ? { contactInfo: { email: "a@b.in" }, socialLinks: {}, homeTheme: {}, razorpayKeyId: "rzp_live_SECRET", emergency: { paymentsFreezed: true }, pricing: { taxPercent: 18 }, referral: { x: 1 } }
          : { success: true, services: [], data: { content: "x", updatedAt: "2026-01-01" } },
    }));
    const { snap } = await loadSnapshot({ API: "https://api.example.test", OFFLINE: false, ALLOW_CACHE: false });
    expect(Object.keys(snap.appConfig).sort()).toEqual(["contactInfo", "defaultBannerEnabled", "homeIconAnimation", "homeIconAnimationEnabled", "homeTheme", "socialLinks"]);
    expect(JSON.stringify(snap)).not.toMatch(/rzp_|paymentsFreezed|taxPercent/);
  });
});
