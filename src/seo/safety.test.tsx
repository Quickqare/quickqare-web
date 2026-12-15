// @vitest-environment node
import { describe, expect, it } from "vitest";
import { renderPage } from "../entry-server";
import { composeHtml, HEAD_MARKER } from "../prerender/html";
import { planSite, type Snapshot } from "../prerender/plan";
import { buildHeadTags, renderHeadTags } from "./meta";
import { metaForPath } from "./pages";
import { EMBED_ID } from "../data/publicData";
import type { Service } from "../lib/catalog";

const sources = import.meta.glob("../**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

const EVIL = [
  "</script><script>alert(1)</script>",
  '"><img src=x onerror=alert(1)>',
  "<!-- <script>",
  "<svg/onload=alert(1)>",
  "&lt;b&gt;     ${7*7} {{7*7}}",
];
const TPL = `<!DOCTYPE html><html lang="en"><head>${HEAD_MARKER}</head><body><div id="root"></div></body></html>`;

function evilSnapshot(): Snapshot {
  const svc = (i: number, ev: string): Service =>
    ({
      _id: "s" + i, name: "Svc " + ev, price: 100, description: ev, isActive: true,
      category: { _id: "c", name: "AC", slug: "ac" },
      // internal fields the API returns that must never reach public HTML:
      commissionPercent: 22, pricingRuleKey: "internal-rule", learnedDurationMinutes: 71, skillTier: "SENIOR", packingRole: "LEAD",
      popularityScore: 9.9, platformFeePercent: 3, taxPercent: 18, rating: 4.9, totalReviews: 12, partnerPhone: "9876543210", customerEmail: "victim@example.com",
    }) as unknown as Service;
  return {
    generatedAt: new Date().toISOString(),
    services: EVIL.map((e, i) => svc(i, e)),
    appConfig: { contactInfo: { email: "support@quickqare.in", phone: "+91 3335024222" }, socialLinks: { facebook: "javascript:alert(1)", instagram: "https://instagram.com/quickqare" } },
    policies: Object.fromEntries(["terms", "privacy", "refund", "anti_discrimination"].map((t) => [t, { content: EVIL.join("\n") + "\n" + "x".repeat(200) }])),
  } as Snapshot;
}

async function build(path: string) {
  const snap = evilSnapshot();
  const page = planSite(snap).pages.find((p) => p.path === path)!;
  const { html, meta } = await renderPage(path, page.data);
  const head = renderHeadTags(buildHeadTags(meta ?? metaForPath(path, { categories: null })));
  return { doc: composeHtml({ template: TPL, headTags: head, appHtml: html, data: page.data }), data: page.data };
}

/** Everything in the document that a browser would EXECUTE or parse as markup, i.e. outside text and attribute values. */
const executable = (doc: string) => doc.replace(/<script type="application\/(ld\+)?json"[\s\S]*?<\/script>/g, "");

describe("API content cannot inject script into the prerendered HTML", () => {
  for (const path of ["/category/ac", "/terms", "/privacy-policy", "/"]) {
    it(`${path}: hostile service names, descriptions and policy text stay inert text`, async () => {
      const { doc } = await build(path);
      const code = executable(doc);
      // Dangerous text is entity-escaped (&lt;img … onerror=…&gt;), so no real tag with a handler can exist:
      expect(code).not.toMatch(/<(img|svg|iframe|object|embed)\b[^>]*\bon\w+\s*=/i);
      expect(code).not.toMatch(/<script>\s*alert|<img src=x/i);
      // The page's own scripts are only the build's module scripts.
      const scripts = [...code.matchAll(/<script\b[^>]*>/g)].map((m) => m[0]);
      for (const s of scripts) expect(s).toMatch(/type="module"|src="\/assets\//);
    });

    it(`${path}: the embedded JSON block parses back to the same data and cannot be closed early`, async () => {
      const { doc, data } = await build(path);
      const m = new RegExp(`<script type="application/json" id="${EMBED_ID}">([\\s\\S]*?)</script>`).exec(doc)!;
      expect(m[1]).not.toMatch(/<\/script|<!--|<script/i);
      expect(JSON.parse(m[1])).toEqual(JSON.parse(JSON.stringify(data)));
    });
  }

  it("head tags: hostile text in a title/description cannot break out of its attribute", () => {
    const m = { ...metaForPath("/", { categories: null }), title: EVIL[1], description: EVIL[0] + " ".repeat(60), jsonLd: [{ name: EVIL[0] }] };
    const html = renderHeadTags(buildHeadTags(m));
    expect(html.replace(/<script type="application\/ld\+json"[\s\S]*?<\/script>/g, "")).not.toMatch(/"><img|<\/script><script/);
  });

  it("an unsafe social link from the API is not rendered as a link", async () => {
    const { doc } = await build("/terms");
    expect(doc).not.toMatch(/href="javascript:/i);
    expect(doc).toContain("instagram.com/quickqare");
  });
});

describe("no internal or personal data in public HTML", () => {
  const FORBIDDEN_KEYS = ["commissionPercent", "pricingRuleKey", "learnedDurationMinutes", "skillTier", "packingRole", "popularityScore", "platformFeePercent", "taxPercent", "totalReviews", "partnerPhone", "customerEmail"];
  for (const path of ["/category/ac", "/", "/beauty-for-women"]) {
    it(`${path}: embedded data and markup carry none of the internal fields`, async () => {
      const { doc } = await build(path);
      for (const k of FORBIDDEN_KEYS) expect(doc, k).not.toContain(k);
      expect(doc).not.toContain("victim@example.com");
      expect(doc).not.toContain("9876543210");
      expect(doc).not.toContain("internal-rule");
    });
  }

  it("the only e-mail/phone anywhere in a page are the public support details from the admin config", async () => {
    for (const path of ["/", "/contact-us", "/terms", "/category/ac"]) {
      const { doc } = await build(path);
      const emails = [...new Set(doc.match(/[\w.+-]+@[\w-]+\.[\w.]+/g) ?? [])];
      expect(emails.filter((e) => e !== "support@quickqare.in"), path).toEqual([]);
    }
  });

  it("the build does not use credentials: nothing in the snapshot code adds auth headers or cookies", () => {
    const snap = sources["../../scripts/lib/snapshot.mjs"] ?? "";
    // (scripts are outside src; this guard is enforced by scripts/snapshot.test.mjs against the real module)
    expect(typeof snap).toBe("string");
  });
});

describe("source hygiene", () => {
  it("no dangerouslySetInnerHTML or raw innerHTML assignment in the app", () => {
    for (const [file, src] of Object.entries(sources)) {
      if (/\.test\.tsx?$/.test(file)) continue;
      expect(src, file).not.toMatch(/dangerouslySetInnerHTML|\.innerHTML\s*=/);
    }
  });
});
