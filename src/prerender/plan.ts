// Turns the build-time API snapshot into the list of static pages to emit, and the sitemap.
// Pure functions (no I/O, no React) so the rules are unit-tested and the same code decides
// "is this page indexable?" for the HTML, the sitemap and the verifier.

import type { EmbeddedData, PolicyType, PublicPolicy } from "../data/publicData";
import { POLICY_TYPES } from "../data/publicData";
import { groupIntoCategories, toUrlSlug, type Service } from "../lib/catalog";
import { beautyCategories, lastModified, projectService, publicCategories, publicService } from "../lib/publicCatalog";
import { POLICY_PAGES, type PolicyPath } from "../seo/pages";
import { SITE_ORIGIN, canonicalPath } from "../seo/site";

export interface Snapshot {
  generatedAt: string;
  services: Service[] | null;
  appConfig: unknown | null;
  policies: Partial<Record<PolicyType, PublicPolicy>>;
}

export interface PlannedPage {
  /** Canonical path ("/", "/terms", "/category/ac"). */
  path: string;
  /** File relative to the output dir ("index.html", "terms.html", "category/ac.html"). */
  file: string;
  data: EmbeddedData;
  /** Force noindex even though the route policy says index — used when required data is missing. */
  degraded?: string;
  /** Last modification of the page's own data, when the API tells us (never invented). */
  lastmod?: string;
}

export function fileForPath(path: string): string {
  const p = canonicalPath(path);
  return p === "/" ? "index.html" : p.slice(1) + ".html";
}

export function planSite(s: Snapshot): { pages: PlannedPage[]; problems: string[] } {
  const problems: string[] = [];
  const pages: PlannedPage[] = [];
  const base: EmbeddedData = { generatedAt: s.generatedAt, ...(s.appConfig ? { appConfig: s.appConfig } : {}) };
  if (!s.appConfig) problems.push("app-config unavailable: contact page cannot be prerendered with real details");

  const grouped = s.services ? groupIntoCategories(s.services) : [];
  if (!s.services || s.services.length === 0) problems.push("service catalog unavailable: category/beauty/home pages are not indexable");

  // Home — projected catalog (everything the tiles, highlights and cart need; galleries are left to the live fetch).
  pages.push({
    path: "/", file: "index.html",
    data: { ...base, ...(s.services?.length ? { services: s.services.map(projectService), scope: "all" as const } : {}) },
    degraded: s.services?.length ? undefined : "no catalog",
  });

  const beauty = beautyCategories(grouped);
  const beautyServices = beauty.flatMap((c) => c.services);
  pages.push({
    path: "/beauty-for-women", file: fileForPath("/beauty-for-women"),
    data: { ...base, ...(beautyServices.length ? { services: beautyServices.map(publicService), scope: [...beauty.map((c) => toUrlSlug(c)), "beauty"] } : {}) },
    degraded: beautyServices.length ? undefined : "no beauty services",
    lastmod: lastModified(beautyServices),
  });

  for (const cat of publicCategories(grouped)) {
    const slug = toUrlSlug(cat);
    pages.push({
      path: "/category/" + slug, file: fileForPath("/category/" + slug),
      data: { ...base, services: cat.services.map(publicService), scope: [slug] },
      lastmod: lastModified(cat.services),
    });
  }

  for (const [path, p] of Object.entries(POLICY_PAGES) as [PolicyPath, (typeof POLICY_PAGES)[PolicyPath]][]) {
    const value = s.policies[p.type];
    const ok = !!value && value.content.trim().length > 0;
    if (!ok) problems.push(`policy "${p.type}" unavailable: ${path} is emitted as noindex and left out of the sitemap`);
    pages.push({
      path, file: fileForPath(path),
      data: { ...base, ...(ok ? { policy: { type: p.type, value: value! } } : {}) },
      degraded: ok ? undefined : "policy text missing",
      lastmod: ok ? value!.updatedAt : undefined,
    });
  }

  pages.push({ path: "/contact-us", file: fileForPath("/contact-us"), data: base, degraded: s.appConfig ? undefined : "no contact details" });
  pages.push({ path: "/register-professional", file: fileForPath("/register-professional"), data: base });
  pages.push({ path: "/delete-account", file: fileForPath("/delete-account"), data: base });
  void POLICY_TYPES;
  return { pages, problems };
}

// ── Sitemap ────────────────────────────────────────────────────────────────────

const xmlEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

export interface SitemapEntry { loc: string; lastmod?: string }

/** Valid sitemap.xml. `lastmod` is written only when it is a real, parseable date. */
export function sitemapXml(entries: readonly SitemapEntry[]): string {
  const seen = new Set<string>();
  const rows: string[] = [];
  for (const e of entries) {
    if (seen.has(e.loc)) continue;
    seen.add(e.loc);
    const t = e.lastmod ? Date.parse(e.lastmod) : NaN;
    const lastmod = Number.isFinite(t) ? `\n    <lastmod>${new Date(t).toISOString().slice(0, 10)}</lastmod>` : "";
    rows.push(`  <url>\n    <loc>${xmlEscape(e.loc)}</loc>${lastmod}\n  </url>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join("\n")}\n</urlset>\n`;
}

/** Sitemap entries for the pages that are indexable AND not degraded. `indexable(path)` comes from the route policy + page meta. */
export function sitemapEntries(pages: readonly PlannedPage[], indexable: (p: PlannedPage) => boolean): SitemapEntry[] {
  return pages
    .filter((p) => !p.degraded && indexable(p))
    .map((p) => ({ loc: SITE_ORIGIN + (p.path === "/" ? "/" : p.path), lastmod: p.lastmod }));
}
