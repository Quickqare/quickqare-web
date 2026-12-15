// Loads every built page in real Chrome (JavaScript on) and fails on hydration or runtime errors.
//   node scripts/verify-hydration.mjs --base http://127.0.0.1:4181 [--pages /,/terms]
// Also loads each page with JavaScript OFF and checks the content is already there (what a crawler without JS sees).
// The server must proxy or stub /api (scripts/serve-dist.mjs --api-proxy …); a down API must not break public pages,
// so --no-api is accepted too (requests to /api then answer 404).
import { launch } from "./lib/browser.mjs";

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf("--" + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const BASE = opt("base", "http://127.0.0.1:4181").replace(/\/$/, "");
const PAGES = opt("pages", "/,/beauty-for-women,/category/ac,/category/mehendi,/terms,/privacy-policy,/refund-policy,/anti-discrimination-policy,/contact-us,/register-professional,/delete-account").split(",");
const IGNORE = /Failed to load resource|favicon|ERR_|\/api\//i;

let fails = 0, checks = 0;
const ok = (c, m) => { checks++; if (!c) { fails++; console.error("  ✗", m); } };

const browser = await launch();
try {
  for (const path of PAGES) {
    // JS disabled
    let p = await browser.newPage();
    await p.setJavaScriptEnabled(false);
    const res = await p.goto(BASE + path, { waitUntil: "load" });
    const s = await p.evaluate(() => ({ h1: document.querySelectorAll("h1").length, text: document.body.innerText.length, links: document.querySelectorAll("a[href]").length, spinner: !!document.querySelector(".animate-spin") }));
    ok(res.status() === 200, `${path} (no JS): HTTP ${res.status()}`);
    ok(s.h1 === 1, `${path} (no JS): ${s.h1} <h1>`);
    ok(s.text > 400 && s.links > 5, `${path} (no JS): content and links present (${s.text} chars, ${s.links} links)`);
    await p.close();

    // JS enabled: no hydration/runtime errors
    p = await browser.newPage();
    const errs = [];
    p.on("pageerror", (e) => errs.push("pageerror: " + String(e).slice(0, 160)));
    p.on("console", (m) => { if (["error", "warning"].includes(m.type()) && !IGNORE.test(m.text())) errs.push(m.type() + ": " + m.text().slice(0, 160)); });
    await p.goto(BASE + path, { waitUntil: "networkidle2" });
    await new Promise((r) => setTimeout(r, 3600)); // past the idle catalog refresh (≤ 3 s)
    const after = await p.evaluate(() => ({ h1: document.querySelectorAll("h1").length, canonical: document.querySelectorAll('link[rel="canonical"]').length, title: document.title, spinner: !!document.querySelector(".animate-spin"), prerendered: document.getElementById("root")?.hasAttribute("data-prerendered") }));
    ok(errs.length === 0, `${path}: console/page errors: ${JSON.stringify(errs)}`);
    ok(after.h1 === 1 && after.canonical === 1 && !after.spinner, `${path}: hydrated page looks right ${JSON.stringify(after)}`);
    await p.close();
  }
} finally {
  await browser.close();
}
console.log(`\n${checks - fails}/${checks} hydration checks passed`);
if (fails) process.exit(1);
