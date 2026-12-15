// @vitest-environment node
import { describe, expect, it } from "vitest";
import { renderPage } from "../entry-server";
import type { Service } from "../lib/catalog";

const cat = (name: string, slug: string) => ({ _id: "c_" + slug, name, slug });
const svc = (id: string, name: string, c: ReturnType<typeof cat>, price = 100, extra: Partial<Service> = {}): Service =>
  ({ _id: id, name, price, category: c, isActive: true, ...extra }) as Service;

const AC = cat("AC", "ac");
const services: Service[] = [
  svc("s1", "AC repair", AC, 499, { description: "Fix cooling problems" }),
  svc("s2", "AC gas refill", AC, 999),
  svc("s3", "Mehendi minimal", cat("Mehendi", "mehendi"), 150),
];

describe("prerendered pages (server render of the real app)", () => {
  it("terms page: policy text, a single h1 and no spinner are in the HTML", async () => {
    const { html, meta } = await renderPage("/terms", {
      generatedAt: "2026-12-15T00:00:00Z",
      policy: { type: "terms", value: { content: "Welcome to QuickQare. These terms apply to every booking.", updatedAt: "2026-12-09T10:00:00Z" } },
    });
    expect(html).toContain("These terms apply to every booking.");
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html).not.toContain("animate-spin");
    expect(html.replace(/<!-- -->/g, "")).toContain("Last updated: 9 December 2026");
    expect(meta?.title).toBe("Terms & Conditions");
  });

  it("policy page without data does not claim content (spinner only) — the build marks it noindex", async () => {
    const { html } = await renderPage("/privacy-policy", {});
    expect(html).not.toContain("This policy is currently being updated");
    expect(html).toContain("animate-spin");
  });

  it("category page: real service names and links, h1, breadcrumb back to home", async () => {
    const { html, meta } = await renderPage("/category/ac", { services: services.filter((s) => (s.category as { slug: string }).slug === "ac"), scope: ["ac"] });
    expect(html).toContain("AC repair");
    expect(html).toContain("AC gas refill");
    expect(html).toContain("Fix cooling problems");
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
    expect(html).toContain('href="/"');
    expect(meta?.path).toBe("/category/ac");
    expect(meta?.jsonLd?.[0]?.["@type"]).toBe("BreadcrumbList");
  });

  it("AC page: options that are booked through a pop-up are also listed in the HTML, active ones only", async () => {
    const opt = (id: string, name: string, price: number, description: string, extra: Partial<Service> = {}) =>
      svc(id, name, AC, price, { description, subCategory: { _id: "sub1", name: "AC installation options" }, ...extra });
    const list = [
      svc("b1", "AC installation", AC, 1099),
      opt("v1", "Split AC installation", 1599, "Indoor and outdoor units"),
      opt("v2", "Window AC installation", 999, "Fitting and performance check"),
      opt("v3", "Cassette AC installation", 2999, "Switched off by the admin", { isActive: false }),
    ];
    const { html } = await renderPage("/category/ac", { services: list, scope: ["ac"] });
    expect(html).toMatch(/<h2[^>]*>AC installation options<\/h2>/);
    expect(html).toMatch(/<h3[^>]*>Split AC installation<\/h3>/);
    expect(html).toMatch(/<h3[^>]*>Window AC installation<\/h3>/);
    expect(html).toContain("Indoor and outdoor units");
    expect(html).toContain("1599");
    expect(html).not.toContain("Cassette AC installation");
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
  });

  it("home page: category tiles are real links, no location overlay, no login state", async () => {
    const { html } = await renderPage("/", { services, scope: "all" });
    expect(html).toContain('href="/category/ac"');
    expect(html).toContain('href="/category/mehendi"');
    expect(html).toContain('href="/beauty-for-women"');
    expect(html).not.toContain("Where should we serve you");
    expect(html).not.toContain("Logout");
    expect(html.match(/<h1[ >]/g)).toHaveLength(1);
  });

  it("not-found route renders the not-found page, not the home page", async () => {
    const { html, meta } = await renderPage("/definitely-not-a-page", {});
    expect(html).toContain("Page not found");
    expect(html).not.toContain("Popular Services");
    expect(meta?.indexable).toBe(false);
  });

  it("private routes never render private content on the server (login gate only)", async () => {
    for (const p of ["/cart", "/bookings", "/bookings/65f1c0aabbccddeeff001122", "/profile"]) {
      const { html, meta } = await renderPage(p, {});
      expect(html).not.toMatch(/65f1c0aa/);
      expect(meta?.indexable).toBe(false);
    }
  });

  it("no browser storage is touched during the server render (the same markup is produced for every visitor)", async () => {
    const a = (await renderPage("/", { services, scope: "all" })).html;
    const b = (await renderPage("/", { services, scope: "all" })).html;
    expect(a).toBe(b);
  });
});
