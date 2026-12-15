// Build-time prerender: turns the built SPA into static HTML for every public page.
//
//   node scripts/prerender.mjs --out dist --ssr dist-ssr [--api https://api.quickqare.in] [--strict] [--offline]
//
// 1. Takes a SNAPSHOT of the public API (service catalog, legal policies, public app config).
// 2. Renders each public page with the real React app (the same tree the browser hydrates).
// 3. Writes <page>.html with: real <title>/description/canonical/robots/Open Graph tags, the rendered
//    content, and the page's data as an embedded JSON block (so hydration matches the markup exactly).
// 4. Writes sitemap.xml (indexable, non-degraded pages only), 404.html and app-shell.html (client-only
//    shells that carry "noindex"), and seo-report.json.
//
// Data policy (never publish what we cannot stand behind):
//  * If the API cannot be reached, the last snapshot is reused ONLY if it is < 24 h old; otherwise the pages
//    that depend on the missing data are emitted as noindex and left out of the sitemap (the app still works:
//    the browser fetches live data).
//  * Nothing is invented: lastmod comes from the API's updatedAt fields; missing data stays missing.

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { loadSnapshot } from "./lib/snapshot.mjs";

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf("--" + name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : def;
};
const flag = (name) => args.includes("--" + name);

const OUT = path.resolve(opt("out", "dist"));
const SSR = path.resolve(opt("ssr", "dist-ssr"));
const API = (opt("api", process.env.SEO_API_BASE || "https://api.quickqare.in")).replace(/\/+$/, "");
const STRICT = flag("strict") || process.env.SEO_STRICT === "1";
const OFFLINE = flag("offline");
const REPORT = path.resolve(opt("report", "reports/seo-report.json"));
const PREVIOUS = opt("previous", "");

const log = (...a) => console.log("[prerender]", ...a);
const warn = (...a) => console.warn("[prerender] WARNING:", ...a);

function chunkPreloads(manifest, srcFile) {
  if (!manifest || !manifest[srcFile]) return [];
  const seen = new Set();
  const walk = (key) => {
    const m = manifest[key];
    if (!m || seen.has(m.file)) return;
    seen.add(m.file);
    for (const imp of m.imports ?? []) walk(imp);
  };
  walk(srcFile);
  return [...seen].map((f) => `<link rel="modulepreload" crossorigin href="/${f}" />`);
}

// The page's Largest Contentful Paint picture is fetched with the HTML instead of after the JavaScript has run.
const attr = (v) => String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
function imagePreload(l) {
  const bits = [`rel="preload"`, `as="image"`, `href="${attr(l.href)}"`];
  if (l.srcSet) bits.push(`imagesrcset="${attr(l.srcSet)}"`);
  if (l.sizes) bits.push(`imagesizes="${attr(l.sizes)}"`);
  bits.push(`fetchpriority="high"`);
  return `<link ${bits.join(" ")} />`;
}

const PAGE_SOURCE = {
  home: "src/pages/HomePage.tsx",
  beauty: "src/pages/BeautyWomenPreviewPage.tsx",
  category: "src/pages/CategoryPage.tsx",
  terms: "src/pages/PolicyPage.tsx",
  privacy: "src/pages/PolicyPage.tsx",
  refund: "src/pages/PolicyPage.tsx",
  "anti-discrimination": "src/pages/PolicyPage.tsx",
  contact: "src/pages/ContactUsPage.tsx",
  "register-professional": "src/pages/RegisterProfessionalPage.tsx",
  "delete-account": "src/pages/DeleteAccountPage.tsx",
};

async function main() {
  const t0 = Date.now();
  const server = await import(pathToFileURL(path.join(SSR, "entry-server.js")).href);
  const template = await readFile(path.join(OUT, "index.html"), "utf8");
  let manifest = null;
  const manifestPath = path.join(OUT, ".vite", "manifest.json");
  if (existsSync(manifestPath)) manifest = JSON.parse(await readFile(manifestPath, "utf8"));

  const { snap: rawSnap, source } = await loadSnapshot({ API, OFFLINE, ALLOW_CACHE: !STRICT });

  // Validate BEFORE rendering anything. A strict (CI) build stops here and the last good release stays live.
  let previous = null;
  if (PREVIOUS && existsSync(PREVIOUS)) {
    try { const p = JSON.parse(await readFile(PREVIOUS, "utf8")); previous = { services: p.snapshot?.services, publicCategories: p.snapshot?.publicCategories, sitemapUrls: p.sitemapUrls }; } catch { warn("previous report unreadable; shrink guard skipped"); }
  }
  const checked = server.validateSnapshot(rawSnap, previous);
  for (const w of checked.warnings) warn(w);
  for (const e of checked.errors) console.error("[prerender] snapshot error:", e);
  if (STRICT && checked.errors.length) {
    console.error("[prerender] --strict: snapshot rejected; nothing was written");
    process.exit(1);
  }
  const snap = checked.cleaned;
  log(`snapshot: ${source}; services=${snap.services?.length ?? 0}; policies=${Object.keys(snap.policies).join(",") || "none"}; appConfig=${snap.appConfig ? "yes" : "no"}`);

  const { pages, problems } = server.planSite(snap);
  const report = { generatedAt: snap.generatedAt, source, api: API, problems: [...problems, ...checked.errors.map((e) => "snapshot: " + e)], warnings: checked.warnings, snapshot: checked.stats, pages: [], shells: [] };
  const grouped = snap.services ? server.groupIntoCategories(snap.services) : null;

  for (const page of pages) {
    const { html, meta, lcp } = await server.renderPage(page.path, page.data);
    const base = server.metaForPath(page.path, { categories: grouped });
    const m = meta ?? base;
    // The page decides its metadata while rendering; the route policy + data availability decide indexability.
    const route = server.resolveRoute(page.path);
    const indexable = !!route && route.policy.indexation === "index" && m.indexable && !page.degraded;
    const finalMeta = { ...m, indexable };
    const issues = server.validateMeta(finalMeta);
    if (issues.length) report.problems.push(`${page.path}: ${issues.join("; ")}`);
    const head = server.renderHeadTags(server.buildHeadTags(finalMeta));
    const preloads = chunkPreloads(manifest, PAGE_SOURCE[route?.policy.id]);
    if (lcp) preloads.push(imagePreload(lcp));
    const doc = server.composeHtml({ template, headTags: head, appHtml: html, data: page.data, preloads });
    const file = path.join(OUT, page.file);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, doc);
    report.pages.push({ path: page.path, file: page.file, indexable, degraded: page.degraded ?? null, lastmod: page.lastmod ?? null, title: finalMeta.title, description: finalMeta.description, bytes: Buffer.byteLength(doc) });
    if (page.degraded) warn(`${page.path} emitted as noindex (${page.degraded})`);
  }

  // Client-only shells: carry "noindex"; the app renders whatever URL is showing.
  const shell = async (file, meta, noscript) => {
    const head = server.renderHeadTags(server.buildHeadTags(meta));
    const doc = server.composeHtml({ template, headTags: head, appHtml: null, noscript });
    await writeFile(path.join(OUT, file), doc);
    report.shells.push({ file, title: meta.title });
  };
  await shell("404.html", server.metaForPath("/this-page-does-not-exist", { categories: null }),
    '<main style="font-family:system-ui,sans-serif;max-width:32rem;margin:6rem auto;padding:0 1rem;text-align:center"><h1>Page not found</h1><p>The page you are looking for does not exist or has moved.</p><p><a href="/">Back to the QuickQare home page</a></p></main>');
  await shell("app-shell.html", { title: "QuickQare — your account", description: "Private QuickQare customer page. Log in to view your cart, bookings and account details.", path: "/app", indexable: false, robots: "noindex, nofollow", noCanonical: true },
    '<main style="font-family:system-ui,sans-serif;max-width:32rem;margin:6rem auto;padding:0 1rem;text-align:center"><h1>QuickQare</h1><p>Please enable JavaScript and log in to use this page.</p><p><a href="/">QuickQare home page</a></p></main>');

  const entries = server.sitemapEntries(pages, (p) => report.pages.find((r) => r.path === p.path)?.indexable === true);
  await writeFile(path.join(OUT, "sitemap.xml"), server.sitemapXml(entries));
  report.sitemapUrls = entries.map((e) => e.loc);
  if (previous?.sitemapUrls) report.removedUrls = previous.sitemapUrls.filter((u) => !report.sitemapUrls.includes(u));

  // Curated redirects / 410s → nginx maps (validated: only genuinely equivalent targets, no chains, no home-page catch-all).
  const rulesFile = path.resolve("config/redirects.json");
  const rules = existsSync(rulesFile) ? JSON.parse(await readFile(rulesFile, "utf8")) : [];
  const rv = server.validateRedirects(rules, report.pages.filter((p) => p.indexable).map((p) => p.path));
  for (const e of rv.errors) report.problems.push("redirects: " + e);
  if (report.removedUrls?.length) for (const u of report.removedUrls) { const p = new URL(u).pathname; if (!rv.rules.some((r) => r.from === p)) report.warnings.push(`${u} was in the previous sitemap and is gone: it will answer 404 (add a redirect/410 rule only if justified)`); }
  const maps = server.renderNginxMaps(rv.rules);
  await mkdir(path.join(path.dirname(REPORT), "nginx"), { recursive: true });
  await writeFile(path.join(path.dirname(REPORT), "nginx", "qq-redirects.map"), maps.redirects);
  await writeFile(path.join(path.dirname(REPORT), "nginx", "qq-gone.map"), maps.gone);

  // Housekeeping: the Vite manifest is a build input only.
  await rm(path.join(OUT, ".vite"), { recursive: true, force: true });
  // The report is a build artefact, NOT part of the published site.
  await mkdir(path.dirname(REPORT), { recursive: true });
  await writeFile(REPORT, JSON.stringify(report, null, 2));

  log(`wrote ${pages.length} pages + ${report.shells.length} shells + sitemap (${entries.length} URLs) in ${Date.now() - t0} ms`);
  for (const p of report.problems) warn(p);
  if (STRICT && report.problems.length) {
    console.error("[prerender] --strict: failing because of the problems above");
    process.exit(1);
  }
}

main().catch((e) => {
  console.error("[prerender] FAILED:", e);
  process.exit(1);
});
