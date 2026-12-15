import { describe, expect, it } from "vitest";
import { validateSnapshot, serviceProblem } from "./validate";
import { planSite, type Snapshot } from "./plan";
import { validateRedirects, renderNginxMaps } from "../seo/redirects";
import type { Service } from "../lib/catalog";

const NOW = new Date().toISOString();
const svc = (id: string, name: string, cat: string, extra: Partial<Service> = {}): Service =>
  ({ _id: id, name, price: 100, isActive: true, category: { _id: "c_" + cat, name: cat.toUpperCase(), slug: cat }, ...extra }) as Service;
const text = (n: number) => "Policy text. ".repeat(Math.ceil(n / 13)).slice(0, n);
const good = (over: Partial<Snapshot> = {}): Snapshot => ({
  generatedAt: NOW,
  services: [svc("1", "AC repair", "ac"), svc("2", "AC gas", "ac"), svc("3", "Mehendi minimal", "mehendi")],
  appConfig: { contactInfo: { email: "support@quickqare.in", phone: "+91 3335024222" }, socialLinks: { facebook: "https://facebook.com/x" } },
  policies: { terms: { content: text(500) }, privacy: { content: text(500) }, refund: { content: text(500) }, anti_discrimination: { content: text(500) } },
  ...over,
});

describe("snapshot validation (stops a bad API answer before it is published)", () => {
  it("accepts a healthy snapshot", () => {
    const r = validateSnapshot(good());
    expect(r.errors).toEqual([]);
    expect(r.stats.publicCategories.sort()).toEqual(["ac", "mehendi"]);
  });

  it.each([
    ["no catalog", { services: null }, /catalog missing/],
    ["empty catalog", { services: [] }, /empty/],
    ["no policies", { policies: {} }, /policy "terms" missing/],
    ["a stub policy", { policies: { terms: { content: "x" }, privacy: { content: text(500) }, refund: { content: text(500) }, anti_discrimination: { content: text(500) } } }, /implausibly short/],
    ["no app-config", { appConfig: null }, /app-config missing/],
    ["malformed contact e-mail", { appConfig: { contactInfo: { email: "not an email" } } }, /email is malformed/],
    ["a 25-hour-old snapshot", { generatedAt: new Date(Date.now() - 25 * 3600_000).toISOString() }, /old \(limit 24 h\)/],
    ["a snapshot from the future", { generatedAt: new Date(Date.now() + 3600_000).toISOString() }, /future/],
    ["no usable timestamp", { generatedAt: "yesterday-ish" }, /generatedAt/],
  ])("rejects: %s", (_n, over, re) => {
    expect(validateSnapshot(good(over as Partial<Snapshot>)).errors.join(" ")).toMatch(re);
  });

  it("drops (never repairs) a malformed service, and rejects when more than 10% are malformed", () => {
    const many = Array.from({ length: 20 }, (_, i) => svc("s" + i, "Service " + i, "ac"));
    const one = validateSnapshot(good({ services: [...many, { _id: "bad", name: "", price: NaN } as unknown as Service] }));
    expect(one.errors).toEqual([]);
    expect(one.cleaned.services).toHaveLength(20);
    expect(one.warnings.join(" ")).toMatch(/service bad dropped/);
    const lots = validateSnapshot(good({ services: [...many.slice(0, 10), ...Array.from({ length: 5 }, (_, i) => ({ _id: "b" + i, name: "x", price: -1 }) as Service)] }));
    expect(lots.errors.join(" ")).toMatch(/malformed \(>10%\)/);
  });

  it.each([
    [{ imageUrl: "javascript:alert(1)" }],
    [{ webImageUrl: "http://insecure.example/x.jpg" }],
    [{ imageUrl: "https://ok.example/x.jpg\"onerror=\"x" }],
    [{ price: 1e9 }],
    [{ name: "x".repeat(300) }],
  ])("a service with an unsafe or implausible field is dropped: %j", (extra) => {
    expect(serviceProblem(svc("1", "Name", "ac", extra as Partial<Service>))).not.toBeNull();
  });

  it("all-inactive catalog and no-public-category catalogs are rejected", () => {
    expect(validateSnapshot(good({ services: [svc("1", "A", "ac", { isActive: false })] })).errors.join(" ")).toMatch(/no active service/);
    expect(validateSnapshot(good({ services: [svc("1", "Cake", "celebration")] })).errors.join(" ")).toMatch(/no public category/);
  });

  it("shrink guard: a catalog that suddenly loses more than half its services is not published", () => {
    const prev = { services: 100, publicCategories: ["ac", "mehendi", "plumbing"] };
    const few = good({ services: Array.from({ length: 30 }, (_, i) => svc("s" + i, "S" + i, "ac")) });
    expect(validateSnapshot(few, prev).errors.join(" ")).toMatch(/shrank from 100 to 30/);
    expect(validateSnapshot(few, null).errors.join(" ")).not.toMatch(/shrank/);
  });

  it("a removed category is a warning with the right advice, not an error", () => {
    const r = validateSnapshot(good(), { services: 3, publicCategories: ["ac", "mehendi", "plumbing"] });
    expect(r.errors).toEqual([]);
    expect(r.warnings.join(" ")).toMatch(/category "plumbing" is no longer public.*404/);
  });
});

describe("catalog changes flow through to the built pages", () => {
  const paths = (s: Snapshot) => planSite(s).pages.map((p) => p.path);
  it("a new category appears; a removed one disappears (so nginx answers 404)", () => {
    const before = paths(good());
    const added = paths(good({ services: [...good().services!, svc("9", "Tap repair", "plumbing")] }));
    expect(added).toContain("/category/plumbing");
    expect(before).not.toContain("/category/plumbing");
    const removed = paths(good({ services: good().services!.filter((s) => (s.category as { slug: string }).slug !== "mehendi") }));
    expect(removed).not.toContain("/category/mehendi");
  });
  it("a category whose services are all switched off is no longer built", () => {
    const off = good().services!.map((s) => ((s.category as { slug: string }).slug === "ac" ? { ...s, isActive: false } : s));
    expect(paths(good({ services: off }))).not.toContain("/category/ac");
  });
  it("a policy update changes the page data and its lastmod", () => {
    const a = planSite(good()).pages.find((p) => p.path === "/terms")!;
    const b = planSite(good({ policies: { ...good().policies, terms: { content: text(600), updatedAt: "2026-12-20T00:00:00Z" } } })).pages.find((p) => p.path === "/terms")!;
    expect(a.data.policy!.value.content).not.toBe(b.data.policy!.value.content);
    expect(b.lastmod).toBe("2026-12-20T00:00:00Z");
  });
});

describe("redirects and gone answers", () => {
  const built = ["/", "/category/ac", "/category/mehendi", "/terms"];
  const ok = { from: "/category/air-conditioning", to: "/category/ac", status: 301 as const, reason: "Renamed: same services, new slug." };

  it("accepts an equivalent-replacement redirect and a 410, and renders nginx maps", () => {
    const r = validateRedirects([ok, { from: "/category/cakes", status: 410, reason: "Cakes were discontinued permanently." }], built);
    expect(r.errors).toEqual([]);
    const m = renderNginxMaps(r.rules);
    expect(m.redirects).toContain('"/category/air-conditioning" "/category/ac";');
    expect(m.gone).toContain('"/category/cakes" 1;');
  });

  it.each([
    [{ ...ok, to: "/" }, /home page/],
    [{ ...ok, to: "/category/nowhere" }, /not a built, indexable page/],
    [{ ...ok, from: "/category/ac" }, /live page/],
    [{ ...ok, from: "/Category/Old/" }, /canonical/],
    [{ ...ok, from: "/cart" }, /cannot be redirected/],
    [{ ...ok, reason: "" }, /reason is required/],
    [{ ...ok, status: 302 }, /301 or 410/],
    [{ from: "/category/x", status: 410, to: "/category/ac", reason: "gone for good" }, /410 must not/],
    [{ ...ok, from: "/category/a?b=1" }, /query string/],
  ])("rejects an unsafe rule: %j", (rule, re) => {
    expect(validateRedirects([rule], built).errors.join(" ")).toMatch(re);
  });

  it("rejects chains and duplicates", () => {
    const chain = validateRedirects([ok, { from: "/category/ac-old", to: "/category/air-conditioning", status: 301, reason: "Older name, same services." }], [...built]);
    expect(chain.errors.join(" ")).toMatch(/chain|not a built/);
    expect(validateRedirects([ok, ok], built).errors.join(" ")).toMatch(/duplicate/);
  });

  it("nginx map output cannot be broken out of by a malicious path", () => {
    const m = renderNginxMaps([{ from: '/a";} location / {', to: "/category/ac", status: 301, reason: "x".repeat(12) }]);
    expect(m.redirects).not.toMatch(/[{} ]\s*location|\{|\}/);
  });
});
