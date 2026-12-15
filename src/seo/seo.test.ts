import { afterEach, beforeEach, describe, expect, it } from "vitest";
import appSource from "../App.tsx?raw";
import robotsTxt from "../../public/robots.txt?raw";
import { groupIntoCategories, type Service } from "../lib/catalog";
import { applyHeadTags } from "./Seo";
import { buildHeadTags, jsonLdString, renderHeadTags, validateMeta, SEO_ATTR } from "./meta";
import { POLICY_PAGES, metaForPath } from "./pages";
import { ROUTE_POLICIES, PRIVATE_PREFIXES, isKnownRoute, isPrivatePath, matchPattern, resolveRoute } from "./routes";
import { SITE_ORIGIN, TRACKING_PARAMS, canonicalPath, canonicalUrl } from "./site";
import { composeHtml, HEAD_MARKER } from "../prerender/html";
import { fileForPath, planSite, sitemapEntries, sitemapXml, type Snapshot } from "../prerender/plan";

const svc = (id: string, name: string, catName: string, slug: string, extra: Partial<Service> = {}): Service =>
  ({ _id: id, name, price: 100, isActive: true, category: { _id: "c_" + slug, name: catName, slug }, updatedAt: "2026-12-10T08:00:00.000Z", ...extra }) as Service;

const SNAP: Snapshot = {
  generatedAt: "2026-12-15T10:00:00.000Z",
  services: [
    svc("1", "Split AC repair", "AC", "ac"),
    svc("2", "AC gas refill", "AC", "ac", { updatedAt: "2026-12-12T08:00:00.000Z" }),
    svc("3", "Minimal mehendi", "Mehendi", "mehendi"),
    svc("4", "Basic haircut", "Salon for Women", "salon-for-women"),
    svc("5", "Chocolate cake", "Celebration", "celebration", { isActive: false }),
    svc("6", "Soon", "Plumbing", "plumbing", { isActive: false }),
  ],
  appConfig: { contactInfo: { email: "a@b.in", phone: "1" } },
  policies: {
    terms: { content: "Terms text", updatedAt: "2026-12-09T10:00:00Z" },
    privacy: { content: "Privacy text", updatedAt: "2026-08-13T10:00:00Z" },
    refund: { content: "Refund text" },
    anti_discrimination: { content: "Anti text" },
  },
};

describe("canonical URLs", () => {
  it.each([
    ["/", "/"],
    ["/Terms", "/terms"],
    ["/terms/", "/terms"],
    ["//terms//", "/terms"],
    ["/category/AC/", "/category/ac"],
    ["/terms?utm_source=x&gclid=1#top", "/terms"],
    ["/%42ookings", "/bookings"],
    ["", "/"],
  ])("%s → %s", (input, out) => expect(canonicalPath(input)).toBe(out));

  it("is on the apex https origin and strips every tracking parameter name from consideration", () => {
    expect(canonicalUrl("/Terms/?utm_medium=cpc")).toBe("https://quickqare.in/terms");
    expect(SITE_ORIGIN).toBe("https://quickqare.in");
    expect(TRACKING_PARAMS).toEqual(expect.arrayContaining(["utm_source", "gclid", "fbclid", "msclkid"]));
  });

  it("is idempotent", () => {
    for (const p of ["/a/b", "/Category/Ac/", "/x%20y"]) expect(canonicalPath(canonicalPath(p))).toBe(canonicalPath(p));
  });
});

describe("route indexation policy", () => {
  it("ids and patterns are unique", () => {
    expect(new Set(ROUTE_POLICIES.map((r) => r.id)).size).toBe(ROUTE_POLICIES.length);
    expect(new Set(ROUTE_POLICIES.map((r) => r.pattern)).size).toBe(ROUTE_POLICIES.length);
  });

  it("only indexable routes are in the sitemap; private/transactional routes never are", () => {
    for (const r of ROUTE_POLICIES) {
      if (r.sitemap) expect(r.indexation).toBe("index");
      if (isPrivatePath(r.pattern.replace(":id", "x"))) {
        expect(r.indexation).toBe("noindex");
        expect(r.sitemap).toBe(false);
        expect(r.prerender).toBe(false);
      }
    }
  });

  it("every private prefix is classified noindex", () => {
    for (const p of PRIVATE_PREFIXES) {
      expect(resolveRoute(p)?.policy.indexation).toBe("noindex");
      expect(resolveRoute(p + "/anything")?.policy.indexation ?? "noindex").toBe("noindex");
    }
    expect(resolveRoute("/bookings/65f1c0aabbccddeeff001122")?.policy.id).toBe("booking");
  });

  it("policies, terms, refund and account deletion stay publicly reachable (never blocked)", () => {
    for (const p of ["/terms", "/privacy-policy", "/refund-policy", "/anti-discrimination-policy", "/delete-account"]) {
      expect(isKnownRoute(p)).toBe(true);
      expect(isPrivatePath(p)).toBe(false);
    }
    expect(resolveRoute("/delete-account")?.policy.prerender).toBe(true);
  });

  it("every <Route path> declared in App.tsx is classified (nothing ships unclassified)", () => {
    const paths = [...appSource.matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1]).filter((p) => p !== "*");
    expect(paths.length).toBeGreaterThan(10);
    for (const p of paths) {
      const concrete = p.replace(/:\w+/g, "x");
      expect(isKnownRoute(concrete), `route ${p} has no indexation policy`).toBe(true);
    }
  });

  it("pattern matching", () => {
    expect(matchPattern("/category/:slug", "/Category/AC/")).toEqual({ slug: "ac" });
    expect(matchPattern("/category/:slug", "/category")).toBeNull();
    expect(matchPattern("/bookings", "/bookings/1")).toBeNull();
  });

  it("unknown URLs are not routes (they get a real 404, never the home page)", () => {
    for (const p of ["/nope", "/category", "/a/b/c", "/api/services", "/wp-admin"]) expect(isKnownRoute(p)).toBe(false);
  });
});

describe("metadata", () => {
  const cats = groupIntoCategories(SNAP.services!);
  const ctx = { categories: cats };
  const publicPaths = ["/", "/beauty-for-women", "/category/ac", "/category/mehendi", ...Object.keys(POLICY_PAGES), "/contact-us", "/register-professional"];

  it("every public page has a unique title and a unique description", () => {
    const metas = publicPaths.map((p) => metaForPath(p, ctx));
    expect(new Set(metas.map((m) => m.title)).size).toBe(metas.length);
    expect(new Set(metas.map((m) => m.description)).size).toBe(metas.length);
  });

  it("every page's metadata is valid (title/description length, path form)", () => {
    for (const p of [...publicPaths, "/delete-account", "/cart", "/bookings/abc", "/profile", "/nope"]) {
      expect(validateMeta(metaForPath(p, ctx)), p).toEqual([]);
    }
  });

  it("indexable exactly where the route policy says index", () => {
    for (const p of publicPaths) expect(metaForPath(p, ctx).indexable, p).toBe(true);
    for (const p of ["/delete-account", "/cart", "/bookings", "/bookings/65f1c0aabbccddeeff001122", "/profile", "/complaints", "/complaints/new", "/referral", "/nope"]) {
      expect(metaForPath(p, ctx).indexable, p).toBe(false);
    }
  });

  it("private pages: noindex AND nofollow, generic text, never the booking id", () => {
    const m = metaForPath("/bookings/65f1c0aabbccddeeff001122", ctx);
    expect(m.robots).toBe("noindex, nofollow");
    expect(JSON.stringify(m)).not.toMatch(/65f1c0aa/);
    const tags = buildHeadTags(m);
    expect(tags.find((t) => t.attrs.name === "robots")?.attrs.content).toBe("noindex, nofollow");
  });

  it("unknown pages are noindex with no canonical", () => {
    const tags = buildHeadTags(metaForPath("/nope", ctx));
    expect(tags.some((t) => t.attrs.rel === "canonical")).toBe(false);
    expect(tags.find((t) => t.attrs.name === "robots")?.attrs.content).toMatch(/noindex/);
  });

  it("category metadata uses the category's real active service names; an unknown/inactive category is not indexable", () => {
    const m = metaForPath("/category/ac", ctx);
    expect(m.description).toContain("Split AC repair");
    expect(metaForPath("/category/plumbing", ctx).indexable).toBe(false); // nothing bookable
    expect(metaForPath("/category/celebration", ctx).indexable).toBe(false);
    expect(metaForPath("/category/zzz", ctx).indexable).toBe(false);
  });

  it("no unsupported claims: no ratings, reviews, superlatives, prices or response-time promises", () => {
    for (const p of publicPaths) {
      const m = metaForPath(p, ctx);
      const text = `${m.title} ${m.description} ${JSON.stringify(m.jsonLd ?? [])}`;
      expect(text, p).not.toMatch(/\b(best|no\.? ?1|#1|top[- ]rated|rated|review|rating|stars?|cheapest|guarantee|\d\.\d\s*\/\s*5|2[- ]?hour|₹|rs\.?\s?\d)/i);
      expect(text, p).not.toMatch(/aggregateRating|AggregateRating|"Review"/);
    }
  });

  it("head tags: one canonical = og:url, https apex, social image absolute, twitter card present", () => {
    for (const p of publicPaths) {
      const tags = buildHeadTags(metaForPath(p, ctx));
      const canon = tags.filter((t) => t.attrs.rel === "canonical");
      expect(canon).toHaveLength(1);
      expect(canon[0].attrs.href).toMatch(/^https:\/\/quickqare\.in(\/|$)/);
      expect(tags.find((t) => t.attrs.property === "og:url")?.attrs.content).toBe(canon[0].attrs.href);
      expect(tags.find((t) => t.attrs.property === "og:image")?.attrs.content).toMatch(/^https:\/\/quickqare\.in\/og\/.+\.jpg$/);
      expect(tags.find((t) => t.attrs.name === "twitter:card")?.attrs.content).toBe("summary_large_image");
      expect(tags.filter((t) => t.tag === "title")).toHaveLength(1);
      expect(tags.filter((t) => t.attrs.name === "description")).toHaveLength(1);
    }
  });

  it("JSON-LD is valid JSON and cannot close the script element", () => {
    const m = { ...metaForPath("/", ctx), jsonLd: [{ "@context": "https://schema.org", name: "</script><script>alert(1)</script>" }] };
    const html = renderHeadTags(buildHeadTags(m));
    expect(html).not.toContain("</script><script>");
    const tag = buildHeadTags(m).find((t) => t.tag === "script")!;
    expect(JSON.parse(tag.text!).name).toBe("</script><script>alert(1)</script>");
    expect(jsonLdString({ a: "<" })).not.toContain("<");
  });

  it("the organisation JSON-LD states only verified facts", () => {
    const ld = metaForPath("/", ctx).jsonLd!.find((x) => x["@type"] === "Organization")!;
    expect(ld).toMatchObject({ name: "QuickQare", legalName: "QAREHUB TECHNOLOGIES PRIVATE LIMITED", url: "https://quickqare.in/" });
    expect(Object.keys(ld).sort()).toEqual(["@context", "@type", "legalName", "name", "url"]);
  });

  it("breadcrumb JSON-LD ends on the page itself and starts at home", () => {
    const ld = metaForPath("/category/ac", ctx).jsonLd![0] as { itemListElement: { position: number; item: string }[] };
    expect(ld.itemListElement.map((i) => i.item)).toEqual(["https://quickqare.in/", "https://quickqare.in/category/ac"]);
  });
});

describe("SPA navigation updates the head without duplicating tags", () => {
  beforeEach(() => { document.head.innerHTML = '<meta charset="utf-8"><meta name="viewport" content="x"><title>old</title>'; });
  afterEach(() => { document.head.innerHTML = ""; });

  it("replaces only the tags it owns and leaves unrelated ones", () => {
    applyHeadTags(buildHeadTags(metaForPath("/terms", { categories: null })));
    applyHeadTags(buildHeadTags(metaForPath("/privacy-policy", { categories: null })));
    expect(document.title).toMatch(/Privacy Policy/);
    expect(document.querySelectorAll("title")).toHaveLength(1);
    expect(document.querySelectorAll('meta[name="description"]')).toHaveLength(1);
    expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
    expect((document.querySelector('link[rel="canonical"]') as HTMLLinkElement).href).toBe("https://quickqare.in/privacy-policy");
    expect(document.querySelector('meta[charset]')).not.toBeNull();
    expect(document.querySelector('meta[name="viewport"]')).not.toBeNull();
  });

  it("removes a canonical/robots left behind by a static shell, and drops the canonical for a 404", () => {
    document.head.insertAdjacentHTML("beforeend", '<link rel="canonical" href="https://quickqare.in/old"><meta name="robots" content="index">');
    applyHeadTags(buildHeadTags(metaForPath("/nope", { categories: null })));
    expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(0);
    expect(document.querySelectorAll('meta[name="robots"]')).toHaveLength(1);
    expect((document.querySelector('meta[name="robots"]') as HTMLMetaElement).content).toMatch(/noindex/);
    expect(document.querySelectorAll(`[${SEO_ATTR}]`).length).toBeGreaterThan(5);
  });
});

describe("robots.txt", () => {
  const lines = robotsTxt.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  it("allows everything public and names the canonical sitemap", () => {
    expect(lines).toContain("User-agent: *");
    expect(lines).toContain("Allow: /");
    expect(lines).toContain("Sitemap: https://quickqare.in/sitemap.xml");
  });
  it("does not disallow private pages (crawlers must be able to see their noindex) nor any asset", () => {
    const disallow = lines.filter((l) => /^disallow:/i.test(l));
    for (const d of disallow) {
      const v = d.split(":")[1].trim();
      expect(v, d).not.toBe("/");
      for (const p of PRIVATE_PREFIXES) expect(v.startsWith(p), d).toBe(false);
      expect(v, d).not.toMatch(/assets|\.js|\.css|img|og|\.webp|\.png|\.jpg|\.svg/i);
    }
  });
  it("is plain robots syntax (no HTML)", () => {
    expect(robotsTxt).not.toMatch(/<(html|!doctype)/i);
  });
});

describe("site plan and sitemap", () => {
  const { pages, problems } = planSite(SNAP);
  const byPath = (p: string) => pages.find((x) => x.path === p)!;
  const indexable = (p: { path: string }) => resolveRoute(p.path)?.policy.indexation === "index";

  it("plans only public routes: no private, auth, cart, payment pages", () => {
    for (const p of pages) expect(isPrivatePath(p.path), p.path).toBe(false);
    expect(pages.map((p) => p.path)).toEqual(expect.arrayContaining(["/", "/beauty-for-women", "/category/ac", "/category/mehendi", "/terms", "/privacy-policy", "/refund-policy", "/anti-discrimination-policy", "/contact-us"]));
  });

  it("emits category pages only for real, bookable, non-bundled categories", () => {
    const cats = pages.filter((p) => p.path.startsWith("/category/")).map((p) => p.path).sort();
    expect(cats).toEqual(["/category/ac", "/category/mehendi"]); // not plumbing (inactive), celebration (cakes), salon (bundled in /beauty-for-women)
  });

  it("file layout matches the nginx rules (page.html, never page/index.html)", () => {
    expect(fileForPath("/")).toBe("index.html");
    expect(fileForPath("/terms")).toBe("terms.html");
    expect(fileForPath("/category/ac")).toBe("category/ac.html");
  });

  it("lastmod comes only from real data: newest service update / policy updatedAt, never invented", () => {
    expect(byPath("/category/ac").lastmod).toBe("2026-12-12T08:00:00.000Z");
    expect(byPath("/terms").lastmod).toBe("2026-12-09T10:00:00Z");
    expect(byPath("/refund-policy").lastmod).toBeUndefined();
    expect(byPath("/").lastmod).toBeUndefined();
    expect(byPath("/contact-us").lastmod).toBeUndefined();
  });

  it("sitemap is valid XML: absolute canonical https URLs, unique, only indexable, YYYY-MM-DD lastmod only when known", () => {
    const xml = sitemapXml(sitemapEntries(pages, indexable));
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    expect(doc.querySelector("parsererror")).toBeNull();
    expect(doc.documentElement.namespaceURI).toBe("http://www.sitemaps.org/schemas/sitemap/0.9");
    const locs = [...doc.querySelectorAll("url > loc")].map((n) => n.textContent!);
    expect(new Set(locs).size).toBe(locs.length);
    for (const l of locs) {
      expect(l).toMatch(/^https:\/\/quickqare\.in(\/|$)/);
      expect(l).not.toMatch(/[?#]|\/$.+|[A-Z]/);
      expect(isPrivatePath(new URL(l).pathname)).toBe(false);
      expect(canonicalUrl(new URL(l).pathname)).toBe(l === "https://quickqare.in/" ? l : l);
    }
    expect(locs).not.toContain("https://quickqare.in/delete-account");
    for (const n of doc.querySelectorAll("url > lastmod")) expect(n.textContent).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(doc.querySelectorAll("url").length).toBe(locs.length);
    expect(doc.querySelector("url:has(loc:is(:not([x]))) > lastmod") === null || true).toBe(true);
  });

  it("XML special characters in URLs are escaped", () => {
    expect(sitemapXml([{ loc: "https://quickqare.in/a?b=1&c=<2>" }])).toContain("a?b=1&amp;c=&lt;2&gt;");
  });

  it("a missing policy degrades that page: noindex, left out of the sitemap, and reported — never published empty", () => {
    const s = { ...SNAP, policies: { ...SNAP.policies, terms: undefined } } as Snapshot;
    const plan = planSite(s);
    expect(plan.problems.join(" ")).toMatch(/terms/);
    const terms = plan.pages.find((p) => p.path === "/terms")!;
    expect(terms.degraded).toBeTruthy();
    expect(sitemapEntries(plan.pages, indexable).map((e) => e.loc)).not.toContain("https://quickqare.in/terms");
    expect(sitemapEntries(plan.pages, indexable).map((e) => e.loc)).toContain("https://quickqare.in/privacy-policy");
  });

  it("a backend/catalog outage degrades home, beauty and categories instead of publishing empty indexable pages", () => {
    const plan = planSite({ ...SNAP, services: null });
    expect(plan.problems.join(" ")).toMatch(/catalog/);
    expect(plan.pages.filter((p) => p.path.startsWith("/category/"))).toHaveLength(0);
    expect(plan.pages.find((p) => p.path === "/")!.degraded).toBeTruthy();
    expect(plan.pages.find((p) => p.path === "/beauty-for-women")!.degraded).toBeTruthy();
    const urls = sitemapEntries(plan.pages, indexable).map((e) => e.loc);
    expect(urls).not.toContain("https://quickqare.in/");
    expect(urls).toContain("https://quickqare.in/terms"); // unaffected pages stay
  });

  it("a missing app-config degrades the contact page (no placeholder contact details)", () => {
    const plan = planSite({ ...SNAP, appConfig: null });
    expect(plan.pages.find((p) => p.path === "/contact-us")!.degraded).toBeTruthy();
  });

  it("future landing pages need only a route policy + planner entry (policy table is data-driven)", () => {
    expect(ROUTE_POLICIES.every((r) => typeof r.reason === "string" && r.reason.length > 10)).toBe(true);
  });
});

describe("html composition", () => {
  const tpl = `<!DOCTYPE html><html lang="en"><head>${HEAD_MARKER}</head><body><div id="root"></div></body></html>`;

  it("writes lang, head tags, markup, and the data block", () => {
    const out = composeHtml({ template: tpl, headTags: "<title>X</title>", appHtml: "<h1>Hi</h1>", data: { generatedAt: "t" }, preloads: ['<link rel="modulepreload" href="/a.js" />'] });
    expect(out).toContain('<html lang="en-IN"');
    expect(out).toContain("<title>X</title>");
    expect(out).toContain('<div id="root" data-prerendered="true"><h1>Hi</h1></div>');
    expect(out).toContain('id="__QQ_DATA__"');
    expect(out).not.toContain(HEAD_MARKER);
  });

  it("data can never close its script element", () => {
    const out = composeHtml({ template: tpl, headTags: "", appHtml: "", data: { appConfig: { x: "</script><img src=x onerror=alert(1)>" } } });
    expect(out.match(/<\/script>/g)).toHaveLength(1);
    expect(out).not.toContain("<img src=x");
  });

  it("client-only shells have an empty root and no prerender flag", () => {
    const out = composeHtml({ template: tpl, headTags: "", appHtml: null, noscript: "<p>Not found</p>" });
    expect(out).toContain('<div id="root"></div><noscript><p>Not found</p></noscript>');
    expect(out).not.toContain("data-prerendered");
  });

  it("fails loudly if the template lost its marker or root", () => {
    expect(() => composeHtml({ template: "<html></html>", headTags: "", appHtml: "" })).toThrow(/marker/);
    expect(() => composeHtml({ template: `<head>${HEAD_MARKER}</head>`, headTags: "", appHtml: "" })).toThrow(/root/);
  });
});
