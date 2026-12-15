// Build-time image optimisation (free, local: sharp/libvips).
//
// The catalog's pictures live on third-party CDNs (Cloudflare R2, Cloudinary) as full-size JPEGs of
// 100–700 KB each, shown in 150–300 px wide cards. This script downloads every picture the public pages
// show, writes right-sized WebP copies (400 and 800 px wide, never upscaled) to public/img/ — which are then
// served from our own origin with a one-year immutable cache — and writes src/generated/image-manifest.json
// so the app knows which pictures have an optimised copy.
//
// Safe by design: an image that cannot be fetched or converted is simply left out of the manifest and the app
// keeps using the original URL. If sharp is unavailable the manifest is empty and nothing changes.
//
//   node scripts/optimize-images.mjs [--api URL] [--offline] [--widths 400,800] [--quality 74]

import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { loadSnapshot } from "./lib/snapshot.mjs";
import { imageHash } from "./lib/hash.mjs";

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf("--" + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const API = opt("api", process.env.SEO_API_BASE || "https://api.quickqare.in").replace(/\/+$/, "");
const WIDTHS = opt("widths", "400,800").split(",").map(Number).filter(Boolean).sort((a, b) => a - b);
const QUALITY = Number(opt("quality", "74"));
const OUT_DIR = path.resolve("public/img");
const RAW_DIR = path.resolve(".seo-cache/img");
const MANIFEST = path.resolve("src/generated/image-manifest.json");
const log = (...a) => console.log("[images]", ...a);
const warn = (...a) => console.warn("[images] WARNING:", ...a);

const isUrl = (u) => typeof u === "string" && /^https:\/\//.test(u.trim());

function collect(snap) {
  const urls = new Set();
  const add = (u) => { if (isUrl(u)) urls.add(u.trim()); };
  for (const s of snap.services ?? []) {
    add(s.webImageUrl); add(s.imageUrl);
    const c = s.category && typeof s.category === "object" ? s.category : null;
    if (c) { add(c.webImageUrl); add(c.imageUrl); }
    for (const v of Object.values(s.faceWaxingAreaImages ?? {})) add(v);
    for (const v of s.webMedia360 ?? []) add(v);
  }
  const icons = snap.appConfig?.homeTheme?.categoryIcons ?? {};
  for (const v of Object.values(icons)) add(v);
  add(snap.appConfig?.homeTheme?.promoIconUrl);
  return [...urls];
}

async function download(url, file) {
  if (existsSync(file)) return;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 30000);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error("HTTP " + res.status);
    await writeFile(file, Buffer.from(await res.arrayBuffer()));
  } finally {
    clearTimeout(t);
  }
}

async function pool(items, n, fn) {
  const out = [];
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const idx = i++; out[idx] = await fn(items[idx], idx); }
  }));
  return out;
}

async function main() {
  let sharp;
  try {
    sharp = (await import("sharp")).default;
  } catch (e) {
    warn("sharp is not available — images stay as they are:", e.message);
    await writeManifest({});
    return;
  }
  const { snap, source } = await loadSnapshot({ API, OFFLINE: args.includes("--offline") }).catch((e) => { warn(e.message); return { snap: null }; });
  if (!snap) { await writeManifest(await readExisting()); return; }
  const urls = collect(snap);
  log(`${urls.length} pictures to check (snapshot: ${source})`);
  await mkdir(OUT_DIR, { recursive: true });
  await mkdir(RAW_DIR, { recursive: true });

  const seen = new Map();
  for (const u of urls) {
    const h = imageHash(u);
    if (seen.has(h) && seen.get(h) !== u) warn(`hash collision ${h}: ${seen.get(h)} / ${u} — second one skipped`);
    else seen.set(h, u);
  }

  const manifest = {};
  let converted = 0, reused = 0, failed = 0, bytesIn = 0, bytesOut = 0;
  await pool([...seen.entries()], 6, async ([h, url]) => {
    try {
      const raw = path.join(RAW_DIR, h + ".src");
      await download(url, raw);
      const buf = await readFile(raw);
      bytesIn += buf.length;
      const meta = await sharp(buf).metadata();
      if (!meta.width || !meta.height) throw new Error("no dimensions");
      const widths = [...new Set(WIDTHS.map((w) => Math.min(w, meta.width)))].sort((a, b) => a - b);
      // The version in the file name changes whenever the source bytes or the encoding settings change, so the
      // files can be cached "immutable" for a year without ever serving a stale picture.
      const v = createHash("sha1").update(buf).update(JSON.stringify({ widths, QUALITY })).digest("hex").slice(0, 8);
      for (const w of widths) {
        const dest = path.join(OUT_DIR, `${h}-${w}.${v}.webp`);
        if (existsSync(dest)) { reused++; continue; }
        await sharp(buf).rotate().resize({ width: w, withoutEnlargement: true }).webp({ quality: QUALITY, effort: 4 }).toFile(dest);
        converted++;
      }
      for (const w of widths) { const n = (await readFile(path.join(OUT_DIR, `${h}-${w}.${v}.webp`))).length; bytesOut += n; }
      manifest[h] = { o: [meta.width, meta.height], w: widths, v };
    } catch (e) {
      failed++;
      warn(`${url.slice(0, 80)}: ${e.message}`);
    }
  });

  // Remove optimised files no picture refers to any more.
  for (const f of await readdir(OUT_DIR)) {
    const m = /^([^-]+)-(\d+)\.([0-9a-f]+)\.webp$/.exec(f);
    if (!m || !manifest[m[1]] || manifest[m[1]].v !== m[3]) await rm(path.join(OUT_DIR, f), { force: true });
  }
  await writeManifest(manifest);
  log(`done: ${Object.keys(manifest).length} pictures, ${converted} new files, ${reused} reused, ${failed} failed; originals ${(bytesIn / 1024).toFixed(0)} KB → all variants ${(bytesOut / 1024).toFixed(0)} KB`);
}

async function readExisting() {
  try { return JSON.parse(await readFile(MANIFEST, "utf8")); } catch { return {}; }
}
async function writeManifest(m) {
  await mkdir(path.dirname(MANIFEST), { recursive: true });
  await writeFile(MANIFEST, JSON.stringify(m));
}

main().catch(async (e) => {
  console.error("[images] FAILED (build continues with original images):", e.message);
  try { await writeManifest(await readExisting()); } catch { /* ignore */ }
});
