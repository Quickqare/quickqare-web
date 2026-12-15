import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RAZORPAY_SCRIPT_URL, __resetRazorpayForTests, loadRazorpay } from "./razorpay";
import indexHtml from "../../index.html?raw";

const scripts = () => document.querySelectorAll<HTMLScriptElement>("script[data-qq-razorpay]");

beforeEach(() => {
  document.head.innerHTML = "";
  delete window.Razorpay;
  __resetRazorpayForTests();
});
afterEach(() => vi.useRealTimers());

/** Simulates the browser finishing (or failing) the script request. */
const finish = (kind: "load" | "error", defineGlobal = true) => {
  const s = scripts()[0];
  if (kind === "load" && defineGlobal) window.Razorpay = function Razorpay() {} as unknown as typeof window.Razorpay;
  s.dispatchEvent(new Event(kind));
};

describe("lazy Razorpay loading", () => {
  it("is NOT in index.html — nothing from Razorpay loads on ordinary pages", () => {
    expect(indexHtml).not.toMatch(/razorpay/i);
  });

  it("requests nothing until the payment flow asks for it", () => {
    expect(scripts()).toHaveLength(0);
  });

  it("injects the official checkout.js once and resolves with the constructor", async () => {
    const p = loadRazorpay();
    expect(scripts()).toHaveLength(1);
    expect(scripts()[0].src).toBe(RAZORPAY_SCRIPT_URL);
    const q = loadRazorpay(); // second caller while the first is in flight
    expect(scripts()).toHaveLength(1);
    finish("load");
    const [A, B] = await Promise.all([p, q]);
    expect(typeof A).toBe("function");
    expect(A).toBe(B);
  });

  it("reuses an already-loaded Razorpay without a second request", async () => {
    const p = loadRazorpay();
    finish("load");
    await p;
    await loadRazorpay();
    expect(scripts()).toHaveLength(1);
  });

  it("rejects when the script is blocked (ad blocker) and cleans up, so Retry can load it", async () => {
    const p = loadRazorpay();
    finish("error");
    await expect(p).rejects.toThrow(/failed to load/);
    expect(scripts()).toHaveLength(0);
    const retry = loadRazorpay(); // customer disabled the blocker and pressed Pay again
    expect(scripts()).toHaveLength(1);
    finish("load");
    await expect(retry).resolves.toBeTypeOf("function");
  });

  it("rejects when the script loads but does not define Razorpay", async () => {
    const p = loadRazorpay();
    finish("load", false);
    await expect(p).rejects.toThrow(/did not initialise/);
    expect(scripts()).toHaveLength(0);
  });

  it("times out instead of leaving the Pay button spinning forever", async () => {
    vi.useFakeTimers();
    const p = loadRazorpay();
    const assertion = expect(p).rejects.toThrow(/timed out/);
    await vi.advanceTimersByTimeAsync(16_000);
    await assertion;
    expect(scripts()).toHaveLength(0);
  });
});
