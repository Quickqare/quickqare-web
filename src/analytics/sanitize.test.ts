import { describe, expect, it } from "vitest";
import { containsPii, sanitizePath, sanitizeTitle } from "./sanitize";
import { isSensitivePath } from "./sensitive";

describe("sanitizePath", () => {
  it("drops query strings and hashes", () => {
    expect(sanitizePath("/category/ac?token=abc&phone=9876543210#frag")).toBe("/category/ac");
  });
  it("masks identifier-like segments", () => {
    expect(sanitizePath("/bookings/65f1c0a9123456789012abcd")).toBe("/bookings/:id");
    expect(sanitizePath("/bookings/1234567890")).toBe("/bookings/:id");
    expect(sanitizePath("/x/9876543210")).toBe("/x/:id");
  });
  it("keeps ordinary route words", () => {
    expect(sanitizePath("/")).toBe("/");
    expect(sanitizePath("/category/ac")).toBe("/category/ac");
    expect(sanitizePath("/privacy-policy")).toBe("/privacy-policy");
  });
});

describe("containsPii / sanitizeTitle", () => {
  it("detects emails and phone-length digit runs", () => {
    expect(containsPii("a@b.co")).toBe(true);
    expect(containsPii("+91 98765 43210")).toBe(true);
    expect(containsPii("AC Service 1.5 ton")).toBe(false);
    expect(containsPii("Pincode 560001")).toBe(false);
  });
  it("caps and scrubs titles", () => {
    expect(sanitizeTitle("x".repeat(500)).length).toBe(120);
    expect(sanitizeTitle("Hello a@b.co")).toBe("Hello [redacted]");
  });
});

describe("sensitive routes", () => {
  it.each(["/cart", "/bookings", "/bookings/abc", "/profile", "/complaints/new", "/referral", "/delete-account", "/register-professional"])(
    "%s is sensitive",
    (p) => expect(isSensitivePath(p)).toBe(true),
  );
  it.each(["/", "/category/ac", "/privacy-policy", "/contact-us", "/bookingsfoo"])("%s is public", (p) =>
    expect(isSensitivePath(p)).toBe(false),
  );
});

// jsdom cannot run Clarity, so assert the masking attribute is actually present on the
// roots of every sensitive modal/route wrapper. Removing it should fail the build.
describe("Clarity masking is wired onto sensitive UI", () => {
  const sources = import.meta.glob<string>("../{App,components/LoginModal,components/BookingModal,components/RatingModal,components/CakeCustomizerModal,pages/HomePage}.tsx", {
    query: "?raw",
    import: "default",
    eager: true,
  });
  const read = (f: string) => {
    const hit = sources[`../${f}`];
    if (typeof hit !== "string") throw new Error(`source not found: ${f}`);
    return hit;
  };
  it.each([
    ["components/LoginModal.tsx"],
    ["components/BookingModal.tsx"],
    ["components/RatingModal.tsx"], // free-text review, mounted globally in App
    ["components/CakeCustomizerModal.tsx"], // free-text notes + reference photos
    ["pages/HomePage.tsx"], // pincode / location modal
  ])("%s has a masked fixed overlay", (file) => {
    expect(read(file)).toMatch(/data-clarity-mask="true" className="fixed inset-0/);
  });

  it("App wraps authenticated, delete-account and register-professional routes", () => {
    const app = read("App.tsx");
    expect(app).toMatch(/const sensitive = /);
    expect(app).toMatch(/const requireAuth = \(el: ReactNode\) => sensitive\(/);
    expect(app).toMatch(/sensitive\(<DeleteAccountPage/);
    expect(app).toMatch(/sensitive\(<RegisterProfessionalPage/);
  });
});
