import { describe, expect, it } from "vitest";
import { metaForPath, POLICY_PAGES } from "./pages";
import { groupIntoCategories, type Service } from "../lib/catalog";

// Public text must not make claims QuickQare cannot back up (see docs/phase-4-production-readiness.md).
// Partner verification is an admin setting, not an enforced guarantee, and there is no rating system,
// response-time commitment, background check or warranty in the product, so none may be promised in public copy.
const sources = import.meta.glob(
  [
    "../pages/{HomePage,CategoryPage,BeautyWomenPreviewPage,ContactUsPage,RegisterProfessionalPage,DeleteAccountPage,PolicyPage,NotFoundPage}.tsx",
    "../components/{Footer,Navbar}.tsx",
    "../data/serviceDetails.ts",
    "../seo/*.ts",
    "!../seo/*.test.ts",
  ],
  { query: "?raw", import: "default", eager: true },
) as Record<string, string>;

const BANNED: [RegExp, string][] = [
  [/\b4\.\d\s*(\/\s*5)?\s*(rated|stars?|rating)|★\s*4\.\d/i, "a numeric rating"],
  [/\b\d+\s*[- ]?\s*(hr|hour)s?\s*(response|arrival|service)/i, "a response-time promise"],
  [/\bin\s+(60|30|45|90)\s*mins?\b/i, "a completion-time promise"],
  [/\bverified\s+(pros?|professionals?|experts?|partners?|electricians?|bakers?|technicians?)\b/i, "'verified' people"],
  [/\bbackground[- ]?check(ed)?\b/i, "background checks"],
  [/\bcertified\b/i, "'certified'"],
  [/\b(service|money[- ]back)?\s*guarantee[d]?\b/i, "a guarantee"],
  [/\bwarranty\b/i, "a warranty"],
  [/\btrusted\b/i, "'trusted'"],
  [/\bpreferred by customers\b/i, "a popularity claim"],
  [/\b(hygienic|organic|natural ingredients)\b/i, "an unverified product claim"],
  [/\b(best|top[- ]rated|no\.?\s?1|#1|most popular)\b(?!\s+left)/i, "a superlative"],
];

describe("no unsupported marketing claims in public copy", () => {
  it("scans the public page sources", () => {
    expect(Object.keys(sources).length).toBeGreaterThan(8);
    const hits: string[] = [];
    for (const [file, src] of Object.entries(sources)) {
      // Only string literals and JSX text are public; comments may legitimately discuss these words.
      const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
      for (const [re, what] of BANNED) {
        const m = code.match(re);
        if (m) hits.push(`${file}: ${what} → "${m[0]}"`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("the replacement wording is what the owner asked for", () => {
    const home = sources["../pages/HomePage.tsx"];
    expect(home).toContain("Quality-focused home services");
    expect(home).toContain("Convenient service scheduling");
    expect(home).toContain("Professional service providers");
  });

  it("route metadata and structured data carry none of it either", () => {
    const svc = (id: string, name: string): Service => ({ _id: id, name, price: 1, isActive: true, category: { _id: "c", name: "AC", slug: "ac" } }) as Service;
    const ctx = { categories: groupIntoCategories([svc("1", "AC repair")]) };
    const paths = ["/", "/beauty-for-women", "/category/ac", "/contact-us", "/register-professional", ...Object.keys(POLICY_PAGES)];
    for (const p of paths) {
      const m = metaForPath(p, ctx);
      const text = `${m.title} ${m.description} ${JSON.stringify(m.jsonLd ?? [])}`;
      for (const [re, what] of BANNED) expect(text, `${p}: ${what}`).not.toMatch(re);
    }
  });
});
