// Post-build SEO gate.   node scripts/verify-seo.mjs --dir dist [--base http://127.0.0.1:4181]
//
// Static checks on the built files (always) and HTTP checks against a running server (when --base is given;
// use scripts/serve-dist.mjs locally, or the real site after deploy). Exit code 1 if anything fails.

import { readFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf("--" + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const DIR = path.resolve(opt("dir", "dist"));
const BASE = opt("base", "");
const ORIGIN = "https://quickqare.in";
const PRIVATE = /^\/(cart|bookings|profile|complaints|referral)(\/|$)/;

let fails = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.error("  ✗", msg); } };
const section = (t) => console.log("\n" + t);

const rd = (f) => readFile(path.join(DIR, f), "utf8");
const attr = (html, re) => (re.exec(html) || [])[1];
const metaContent = (html, name) => attr(html, new RegExp(`<meta[^>]+(?:name|property)="${name}"[^>]+content="([^"]*)"`)) ?? attr(html, new RegExp(`<meta[^>]+content="([^"]*)"[^>]+(?:name|property)="${name}"`));
const decode = (s) => (s ?? "").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const fileForPath = (p) => (p === "/" ? "index.html" : p.slice(1) + ".html");
const canonical = (p) => {
  let x = p.split(/[?#]/)[0];
  try { x = decodeURIComponent(x); } catch { /* keep */ }
  x = x.toLowerCase().replace(/\/{2,}/g, "/");
  return x.length > 1 ? x.replace(/\/+$/, "") : x || "/";
};

async function main() {
  // ── robots.txt ─────────────────────────────────────────────────────────────
  section("robots.txt");
  const robots = await rd("robots.txt");
  ok(/^User-agent:\s*\*/mi.test(robots), "robots.txt has a User-agent group");
  ok(/^Allow:\s*\/\s*$/mi.test(robots), "robots.txt allows /");
  ok(new RegExp(`^Sitemap:\\s*${ORIGIN}/sitemap\\.xml\\s*$`, "mi").test(robots), "robots.txt names the canonical sitemap");
  ok(!/<html/i.test(robots), "robots.txt is not HTML");
  for (const m of robots.matchAll(/^Disallow:\s*(\S*)/gim)) {
    ok(m[1] !== "/" && !PRIVATE.test(m[1]) && !/assets|img|\.js|\.css/.test(m[1]), `robots.txt does not block ${m[1]}`);
  }

  // ── sitemap ────────────────────────────────────────────────────────────────
  section("sitemap.xml");
  const sm = await rd("sitemap.xml");
  ok(sm.startsWith('<?xml version="1.0" encoding="UTF-8"?>'), "sitemap has an XML declaration");
  ok(/<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/.test(sm), "sitemap uses the sitemap namespace");
  const urls = [...sm.matchAll(/<url>\s*<loc>([^<]+)<\/loc>(?:\s*<lastmod>([^<]+)<\/lastmod>)?\s*<\/url>/g)].map((m) => ({ loc: m[1], lastmod: m[2] }));
  ok(urls.length > 0 && (sm.match(/<url>/g) || []).length === urls.length, "every <url> has a <loc> (and optional lastmod) in the expected shape");
  ok(new Set(urls.map((u) => u.loc)).size === urls.length, "sitemap URLs are unique");
  const pages = {};
  for (const u of urls) {
    const p = u.loc.startsWith(ORIGIN) ? u.loc.slice(ORIGIN.length) || "/" : null;
    ok(p !== null, `${u.loc} is on ${ORIGIN}`);
    if (p === null) continue;
    ok(canonical(p) === p && !/[?#]/.test(p), `${u.loc} is a canonical URL`);
    ok(!PRIVATE.test(p), `${u.loc} is not a private page`);
    ok(!u.lastmod || /^\d{4}-\d{2}-\d{2}$/.test(u.lastmod), `${u.loc} lastmod is a date`);
    const f = fileForPath(p);
    ok(existsSync(path.join(DIR, f)), `${u.loc} has a built file (${f})`);
    if (!existsSync(path.join(DIR, f))) continue;
    const html = await rd(f);
    ok(attr(html, /<link rel="canonical" href="([^"]+)"/) === u.loc, `${u.loc}: canonical equals the sitemap URL`);
    ok(/index/.test(metaContent(html, "robots") ?? "") && !/noindex/.test(metaContent(html, "robots") ?? ""), `${u.loc}: indexable (robots meta)`);
    pages[p] = html;
  }

  // Category tiles must stay real links: crawlers follow <a href>, they do not click buttons.
  for (const p of Object.keys(pages).filter((x) => x.startsWith("/category/") || x === "/beauty-for-women")) {
    ok(new RegExp(`<a\\b[^>]*href="${p}"`).test(pages["/"] ?? ""), `home page HTML links to ${p} with a real <a href>`);
  }

  // ── every built page ───────────────────────────────────────────────────────
  section("prerendered pages");
  const all = (await readdir(DIR, { recursive: true })).filter((f) => f.endsWith(".html")).map((f) => f.replace(/\\/g, "/"));
  const titles = new Map(), descs = new Map();
  for (const f of all) {
    const html = await rd(f);
    const shell = f === "404.html" || f === "app-shell.html";
    const title = decode(attr(html, /<title[^>]*>([^<]*)<\/title>/));
    const desc = decode(metaContent(html, "description"));
    ok(!!title && title.length <= 70, `${f}: has a title ≤ 70 chars`);
    ok(!!desc && desc.length >= 50 && desc.length <= 170, `${f}: has a 50–170 char description`);
    ok((html.match(/<title/g) || []).length === 1 && (html.match(/name="description"/g) || []).length === 1, `${f}: exactly one title and one description`);
    ok((html.match(/rel="canonical"/g) || []).length <= 1, `${f}: at most one canonical`);
    ok(/<html lang="en-IN"/.test(html), `${f}: html lang=en-IN`);
    ok(!/localhost|127\.0\.0\.1|\[object Object\]|>undefined</.test(html), `${f}: no localhost / [object Object] / undefined text`);
    ok(!html.includes("<!--qq-seo-head-->"), `${f}: head marker replaced`);
    ok(!/<script[^>]*src="https:\/\/checkout\.razorpay\.com/.test(html), `${f}: no Razorpay script tag (loaded on demand)`);
    if (!shell) {
      titles.set(title, [...(titles.get(title) || []), f]);
      descs.set(desc, [...(descs.get(desc) || []), f]);
      ok(/data-prerendered="true"/.test(html), `${f}: carries prerendered markup`);
      ok((html.match(/<h1[ >]/g) || []).length === 1, `${f}: exactly one <h1>`);
      ok(!/Where should we serve you|animate-spin/.test(html.replace(/<script[\s\S]*?<\/script>/g, "")) || /noindex/.test(metaContent(html, "robots") ?? ""), `${f}: no overlay/spinner in an indexable page`);
      // JSON-LD parses; embedded data parses
      for (const m of html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
        try { JSON.parse(m[1]); ok(true, ""); } catch { ok(false, `${f}: invalid JSON-LD`); }
      }
      const data = attr(html, /<script type="application\/json" id="__QQ_DATA__">([\s\S]*?)<\/script>/);
      try { JSON.parse(data); ok(true, ""); } catch { ok(false, `${f}: embedded data is not valid JSON`); }
      // internal links
      const body = html.slice(html.indexOf('<div id="root"'));
      for (const m of body.matchAll(/<a [^>]*?href="([^"]+)"/g)) {
        const href = decode(m[1]);
        if (/^(https?:|mailto:|tel:|#)/.test(href)) continue;
        const p = canonical(href);
        const known = p === "/" || PRIVATE.test(p) || existsSync(path.join(DIR, fileForPath(p))) || existsSync(path.join(DIR, p.slice(1)));
        ok(known, `${f}: internal link ${href} resolves`);
      }
      // images
      for (const m of body.matchAll(/<img\b[^>]*>/g)) {
        ok(/\balt="/.test(m[0]), `${f}: <img> has alt (${m[0].slice(0, 60)})`);
        const src = attr(m[0], /\bsrc="([^"]+)"/);
        if (src?.startsWith("/img/")) {
          ok(existsSync(path.join(DIR, src)), `${f}: optimised image exists (${src})`);
          ok(/\bwidth="\d+"/.test(m[0]) && /\bheight="\d+"/.test(m[0]), `${f}: optimised <img> has width/height`);
        }
      }
    } else {
      ok(/noindex/.test(metaContent(html, "robots") ?? ""), `${f}: shell is noindex`);
      ok(!/rel="canonical"/.test(html), `${f}: shell has no canonical`);
      ok(!/data-prerendered/.test(html), `${f}: shell is client-only`);
    }
    if (/private|app-shell/.test(f)) ok(/nofollow/.test(metaContent(html, "robots") ?? ""), `${f}: private shell is nofollow`);
  }
  for (const [t, fs] of titles) ok(fs.length === 1, `title "${t}" is unique (used by ${fs.join(", ")})`);
  for (const [d, fs] of descs) ok(fs.length === 1, `description is unique (used by ${fs.join(", ")})`);
  ok(existsSync(path.join(DIR, "og/quickqare-og.jpg")), "social image exists");
  ok(existsSync(path.join(DIR, "favicon.svg")), "favicon exists");

  // ── HTTP behaviour ─────────────────────────────────────────────────────────
  if (BASE) {
    section(`HTTP behaviour @ ${BASE}`);
    const get = async (p, init = {}) => fetch(BASE + p, { redirect: "manual", ...init });
    const expectStatus = async (p, status, extra) => {
      const r = await get(p);
      ok(r.status === status, `GET ${p} → ${status} (got ${r.status})`);
      if (extra) await extra(r);
      return r;
    };
    await expectStatus("/", 200, (r) => ok(/text\/html/.test(r.headers.get("content-type")), "/ is text/html"));
    for (const p of Object.keys(pages)) await expectStatus(p, 200);
    await expectStatus("/robots.txt", 200, async (r) => { ok(/text\/plain/.test(r.headers.get("content-type")), "robots.txt is text/plain"); ok(!/<html/i.test(await r.text()), "robots.txt is not the SPA"); });
    await expectStatus("/sitemap.xml", 200, async (r) => { ok(/xml/.test(r.headers.get("content-type")), "sitemap.xml is XML"); ok((await r.text()).startsWith("<?xml"), "sitemap.xml body is XML, not the SPA"); });
    await expectStatus("/terms/", 301, (r) => ok(r.headers.get("location") === "/terms" || r.headers.get("location")?.endsWith("/terms"), "trailing slash → 301 to the slashless URL (single hop)"));
    await expectStatus("/terms/?utm_source=x", 301, (r) => ok(/\/terms\?utm_source=x$/.test(r.headers.get("location") ?? ""), "redirect keeps the query string (attribution survives)"));
    await expectStatus("/terms?utm_source=newsletter&gclid=abc", 200);
    await expectStatus("/index.html", 301);
    await expectStatus("/terms.html", 404);
    await expectStatus("/Terms", 404);
    for (const p of ["/does-not-exist", "/category/does-not-exist", "/wp-login.php", "/api/services", "/.env", "/category"]) {
      await expectStatus(p, 404, async (r) => ok(/noindex/.test(r.headers.get("x-robots-tag") ?? ""), `${p}: 404 carries X-Robots-Tag noindex`));
    }
    for (const p of ["/cart", "/bookings", "/bookings/65f1c0aabbccddeeff001122", "/profile", "/complaints", "/complaints/new", "/referral"]) {
      await expectStatus(p, 200, async (r) => {
        ok(/noindex/.test(r.headers.get("x-robots-tag") ?? ""), `${p}: X-Robots-Tag noindex`);
        const t = await r.text();
        ok(/noindex/.test(metaContent(t, "robots") ?? ""), `${p}: noindex in the HTML too`);
        ok(!t.includes("65f1c0aa"), `${p}: URL id not echoed into the HTML`);
      });
    }
    const a = await get("/assets/" + (await readdir(path.join(DIR, "assets"))).find((f) => f.endsWith(".js")));
    ok(/immutable/.test(a.headers.get("cache-control") ?? "") && /max-age=31536000/.test(a.headers.get("cache-control") ?? ""), "hashed JS is cached immutable for a year");
    const h = await get("/");
    ok(/no-cache/.test(h.headers.get("cache-control") ?? ""), "HTML is revalidated (no-cache), never cached as immutable");
    const imgs = (await readdir(path.join(DIR, "img")).catch(() => [])).slice(0, 1);
    for (const f of imgs) { const r = await get("/img/" + f); ok(/immutable/.test(r.headers.get("cache-control") ?? ""), "optimised images are cached immutable"); }
  }

  console.log(`\n${checks - fails}/${checks} checks passed`);
  if (fails) { console.error(`${fails} FAILED`); process.exit(1); }
}

main().catch((e) => { console.error(e); process.exit(1); });
