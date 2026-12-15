// Keyboard, focus, label and target-size checks in real Chrome at phone / tablet / desktop widths.
//   node scripts/verify-a11y.mjs --base http://127.0.0.1:4181
// (Colour contrast is measured by Lighthouse/axe — see docs/phase-4-production-readiness.md.)
import { launch } from "./lib/browser.mjs";

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf("--" + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const BASE = opt("base", "http://127.0.0.1:4181").replace(/\/$/, "");
const PAGES = opt("pages", "/,/category/ac,/beauty-for-women,/terms,/contact-us,/register-professional,/delete-account").split(",");
const WIDTHS = [[375, 800], [768, 1000], [1280, 900]];

let fails = 0, checks = 0;
const ok = (c, m) => { checks++; if (!c) { fails++; console.error("  ✗", m); } };

const browser = await launch();
try {
  for (const [w, h] of WIDTHS) {
    for (const path of PAGES) {
      const tag = `${w}px ${path}`;
      const p = await browser.newPage();
      await p.setViewport({ width: w, height: h });
      await p.goto(BASE + path, { waitUntil: "networkidle2" });
      await new Promise((r) => setTimeout(r, 800));

      // Static structure
      const s = await p.evaluate(() => {
        const visible = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none"; };
        const name = (el) => {
          const al = el.getAttribute("aria-label"); if (al?.trim()) return al.trim();
          const lb = el.getAttribute("aria-labelledby"); if (lb) { const t = lb.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" ").trim(); if (t) return t; }
          if (el.id) { const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`); if (l?.textContent.trim()) return l.textContent.trim(); }
          if (el.closest("label")?.textContent.trim()) return el.closest("label").textContent.trim();
          const t = (el.innerText || el.textContent || "").trim(); if (t) return t;
          const img = el.querySelector("img[alt]"); if (img?.alt.trim()) return img.alt.trim();
          return el.getAttribute("title")?.trim() || "";
        };
        const interactive = [...document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, [role=button], [tabindex]:not([tabindex="-1"])')].filter(visible);
        const unnamed = interactive.filter((el) => !name(el)).map((el) => el.outerHTML.slice(0, 90));
        const small = interactive
          .filter((el) => !el.className?.toString().includes("sr-only"))
          .filter((el) => !(el.tagName === "A" && el.closest("p, li, span, nav") && getComputedStyle(el).display === "inline"))
          .filter((el) => { const r = el.getBoundingClientRect(); return r.width < 24 || r.height < 24; })
          .map((el) => { const r = el.getBoundingClientRect(); return `${Math.round(r.width)}x${Math.round(r.height)} ${el.outerHTML.slice(0, 70)}`; });
        const imgsNoAlt = [...document.images].filter((i) => !i.hasAttribute("alt")).map((i) => i.src.slice(-40));
        const inputsNoLabel = [...document.querySelectorAll("input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea")].filter(visible).filter((el) => !name(el) && !el.getAttribute("placeholder")).map((el) => el.outerHTML.slice(0, 80));
        return { h1: document.querySelectorAll("h1").length, lang: document.documentElement.lang, hasMain: !!document.getElementById("main-content"), unnamed, small, imgsNoAlt, inputsNoLabel, overflow: document.documentElement.scrollWidth - window.innerWidth };
      });
      ok(s.h1 === 1, `${tag}: ${s.h1} <h1>`);
      ok(s.lang === "en-IN", `${tag}: html lang is "${s.lang}"`);
      ok(s.hasMain, `${tag}: #main-content landmark exists`);
      ok(s.unnamed.length === 0, `${tag}: controls without an accessible name: ${JSON.stringify(s.unnamed)}`);
      ok(s.small.length === 0, `${tag}: targets smaller than 24×24: ${JSON.stringify(s.small)}`);
      ok(s.imgsNoAlt.length === 0, `${tag}: images without alt: ${JSON.stringify(s.imgsNoAlt)}`);
      ok(s.inputsNoLabel.length === 0, `${tag}: unlabeled inputs: ${JSON.stringify(s.inputsNoLabel)}`);
      ok(s.overflow <= 0, `${tag}: horizontal overflow ${s.overflow}px`);

      // Keyboard: skip link first, then every focus stop is visible, named and shows a focus indicator.
      await p.evaluate(() => { document.activeElement?.blur?.(); window.scrollTo(0, 0); });
      await p.keyboard.press("Tab");
      const skip = await p.evaluate(() => { const a = document.activeElement; const r = a?.getBoundingClientRect(); return { text: a?.textContent?.trim(), href: a?.getAttribute("href"), visible: !!r && r.width > 1 && r.height > 1 }; });
      ok(skip.text === "Skip to main content" && skip.href === "#main-content" && skip.visible, `${tag}: first Tab stop is a visible skip link (${JSON.stringify(skip)})`);
      await p.keyboard.press("Enter");
      const moved = await p.evaluate(() => document.activeElement?.id);
      ok(moved === "main-content", `${tag}: skip link moves focus to the main content (${moved})`);

      const stops = [];
      for (let i = 0; i < 40; i++) {
        await p.keyboard.press("Tab");
        const f = await p.evaluate(() => {
          const el = document.activeElement;
          if (!el || el === document.body) return null;
          const cs = getComputedStyle(el), r = el.getBoundingClientRect();
          const outline = cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2 && cs.outlineColor !== "rgba(0, 0, 0, 0)";
          const shadow = cs.boxShadow && cs.boxShadow !== "none";
          const nm = (el.getAttribute("aria-label") || el.innerText || el.textContent || el.getAttribute("title") || el.getAttribute("placeholder") || "").trim();
          return { tag: el.tagName, name: nm.slice(0, 40), indicator: outline || !!shadow, onScreen: r.width > 0 && r.height > 0, sr: el.className?.toString().includes("sr-only") };
        });
        if (!f) break;
        stops.push(f);
      }
      ok(stops.length >= 5, `${tag}: keyboard can reach interactive content (${stops.length} stops)`);
      const bad = stops.filter((f) => !f.indicator || !f.name || !f.onScreen);
      ok(bad.length === 0, `${tag}: focus stops without indicator/name: ${JSON.stringify(bad.slice(0, 3))}`);
      await p.close();
    }
  }
} finally {
  await browser.close();
}
console.log(`\n${checks - fails}/${checks} accessibility checks passed`);
if (fails) process.exit(1);
