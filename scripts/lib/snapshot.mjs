// Build-time snapshot of the public API, shared by scripts/prerender.mjs and scripts/optimize-images.mjs.
//
// Data policy (never publish what we cannot stand behind):
//  * Live data is always preferred.
//  * If the API cannot be reached, the last snapshot is reused ONLY if it is < 24 h old.
//  * Nothing is invented; anything missing stays missing and the pages that need it degrade (see prerender).

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

const MAX_STALE_MS = 24 * 60 * 60 * 1000;
export const CACHE = path.resolve(".seo-cache/snapshot.json");
let RETRY_DELAY_MS = 400;
/** Tests only. */
export const __setRetryDelay = (ms) => { RETRY_DELAY_MS = ms; };
const warn = (...a) => console.warn("[snapshot] WARNING:", ...a);

async function getJson(url, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 15000);
      const res = await fetch(url, { signal: ctl.signal, headers: { accept: "application/json" } });
      clearTimeout(t);
      if (!res.ok) throw new Error("HTTP " + res.status);
      return await res.json();
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, RETRY_DELAY_MS * (i + 1)));
    }
  }
  throw last;
}

const stripTags = (raw) => String(raw ?? "").replace(/<[^>]+>/g, "").trim();

async function fetchSnapshot(API) {
  const snap = { generatedAt: new Date().toISOString(), services: null, appConfig: null, policies: {} };
  try {
    const r = await getJson(`${API}/api/services?includeInactive=true`);
    const list = Array.isArray(r) ? r : Array.isArray(r?.services) ? r.services : Array.isArray(r?.data) ? r.data : [];
    if (list.length) snap.services = list;
  } catch (e) {
    warn("services:", e.message);
  }
  try {
    const c = await getJson(`${API}/api/app-config`);
    // Public, non-sensitive fields only.
    snap.appConfig = {
      contactInfo: c.contactInfo, socialLinks: c.socialLinks, homeTheme: c.homeTheme,
      defaultBannerEnabled: c.defaultBannerEnabled, homeIconAnimationEnabled: c.homeIconAnimationEnabled, homeIconAnimation: c.homeIconAnimation,
    };
  } catch (e) {
    warn("app-config:", e.message);
  }
  for (const type of ["privacy", "terms", "refund", "anti_discrimination"]) {
    try {
      const r = await getJson(`${API}/api/policies/${type}`);
      const content = stripTags(r?.data?.content);
      if (content) snap.policies[type] = { content, updatedAt: r.data.updatedAt };
    } catch (e) {
      warn(`policy ${type}:`, e.message);
    }
  }
  return snap;
}

export async function loadSnapshot({ API, OFFLINE, ALLOW_CACHE = true }) {
  if (!OFFLINE) {
    const live = await fetchSnapshot(API);
    const complete = live.services && live.appConfig && Object.keys(live.policies).length === 4;
    if (complete) {
      await mkdir(path.dirname(CACHE), { recursive: true });
      await writeFile(CACHE, JSON.stringify(live));
      return { snap: live, source: "live" };
    }
    // Partial live data: fill the gaps from a recent cache, never from an old one.
    // Strict/CI builds never fill gaps from an old copy: a partial API answer must stop the build, not be patched.
    if (ALLOW_CACHE && existsSync(CACHE)) {
      const cached = JSON.parse(await readFile(CACHE, "utf8"));
      const age = Date.now() - Date.parse(cached.generatedAt);
      if (age < MAX_STALE_MS) {
        warn(`using ${Math.round(age / 60000)} min old cached data for what the API did not return`);
        return {
          snap: {
            generatedAt: live.generatedAt,
            services: live.services ?? cached.services,
            appConfig: live.appConfig ?? cached.appConfig,
            policies: { ...cached.policies, ...live.policies },
          },
          source: "live+cache",
        };
      }
      warn("cached snapshot is older than 24 h and is NOT used");
    }
    return { snap: live, source: "live-partial" };
  }
  if (!existsSync(CACHE)) throw new Error("--offline needs .seo-cache/snapshot.json from an earlier build");
  const cached = JSON.parse(await readFile(CACHE, "utf8"));
  const age = Date.now() - Date.parse(cached.generatedAt);
  if (age >= MAX_STALE_MS) throw new Error("cached snapshot is older than 24 h; run without --offline");
  return { snap: cached, source: "cache" };
}

