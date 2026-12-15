#!/usr/bin/env node
// Tells IndexNow (Bing, Yandex, Seznam, Naver) which public pages of quickqare.in were added, changed or removed.
// Run it AFTER a release is live and has passed deploy/web-healthcheck.sh. Guide: docs/indexnow.md
//
//   node scripts/indexnow.mjs --state <file> --init     record what is live now as the baseline; sends nothing
//   node scripts/indexnow.mjs --state <file>            dry run: print what would be sent; sends nothing
//   node scripts/indexnow.mjs --state <file> --send     submit — ALSO needs INDEXNOW_ENABLED=true in the environment
//
// The source of truth is the live site, not the build: a deployment that failed or was rolled back changes nothing
// here, so it can never be announced. The state file holds a fingerprint per URL and is only advanced after IndexNow
// accepted the submission, which gives both de-duplication (same content → nothing to send) and retry on a later run.
//
// Exit code is 0 for every operational failure (site unreachable, IndexNow down, …): a notification must never fail
// or roll back a deployment. Only wrong command-line usage exits non-zero.

import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

// Not a secret: IndexNow requires it to be public at https://<host>/<key>.txt (public/<key>.txt in this repo).
export const KEY = "92a648da0044b8bf4964cc6658148673";
export const ENDPOINT = "https://api.indexnow.org/indexnow";
const PRIVATE = /^\/(cart|bookings|profile|complaints|referral|delete-account)(\/|$)/;
const RETRY_DELAYS_MS = [5_000, 30_000, 120_000];

class Skip extends Error {}

/** Fingerprint of what a searcher would notice. Ignores asset file names, class names and embedded build data. */
export function fingerprint(html) {
  const pick = (re) => (re.exec(html) || [])[1] ?? "";
  const ld = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const body = html.slice(Math.max(html.indexOf("<body"), 0))
    .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/g, " ");
  const alts = [...body.matchAll(/\balt="([^"]*)"/g)].map((m) => m[1]);
  const text = body.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const parts = [pick(/<title[^>]*>([^<]*)/), pick(/name="description" content="([^"]*)"/), ld, alts, text];
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

const isNoindex = (res, html) =>
  /noindex/i.test(res.headers.get("x-robots-tag") ?? "") || /<meta[^>]+name="robots"[^>]+content="[^"]*noindex/i.test(html);

export function isSubmittable(url, site) {
  let u;
  try { u = new URL(url); } catch { return false; }
  return u.origin === site && !u.search && !u.hash && !u.username && !PRIVATE.test(u.pathname.toLowerCase());
}

async function get(fetchFn, url) {
  const res = await fetchFn(url, {
    redirect: "manual",
    headers: { "cache-control": "no-cache", "user-agent": "quickqare-indexnow" },
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 429 || res.status >= 500) throw new Skip(`${url} answered ${res.status}`);
  return { res, body: await res.text() };
}

/** Compares the live site with the saved state. Throws Skip if the site cannot be read reliably. */
export async function plan({ site, state, fetchFn, log }) {
  const sm = await get(fetchFn, `${site}/sitemap.xml`);
  if (sm.res.status !== 200 || !sm.body.startsWith("<?xml")) throw new Skip(`sitemap.xml is not readable (HTTP ${sm.res.status})`);
  const urls = [...new Set([...sm.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim()))].filter((u) => isSubmittable(u, site));
  if (urls.length < 5) throw new Skip(`sitemap.xml lists only ${urls.length} public URLs; that looks broken`);

  const next = {}, added = [], modified = [], removed = [];
  for (const url of urls) {
    const { res, body } = await get(fetchFn, url);
    const canonical = (/<link rel="canonical" href="([^"]+)"/.exec(body) || [])[1];
    if (res.status !== 200 || isNoindex(res, body) || canonical !== url) {
      log(`  skipped ${url} (HTTP ${res.status}, or noindex, or canonical elsewhere)`);
      if (state[url]) next[url] = state[url];
      continue;
    }
    next[url] = fingerprint(body);
    if (!state[url]) added.push(url);
    else if (state[url] !== next[url]) modified.push(url);
  }
  for (const url of Object.keys(state)) {
    if (urls.includes(url) || !isSubmittable(url, site)) continue;
    // Missing from the sitemap is not proof. Announce a removal only if the URL itself says it is gone.
    const { res, body } = await get(fetchFn, url);
    const gone = [301, 308, 404, 410].includes(res.status) || (res.status === 200 && isNoindex(res, body));
    if (gone) removed.push(url);
    else { next[url] = state[url]; log(`  ${url} left the sitemap but still answers as an indexable page; not announced`); }
  }
  return { next, added, modified, removed };
}

export async function submit({ site, urlList, fetchFn, sleep, log, endpoint = ENDPOINT }) {
  const keyLocation = `${site}/${KEY}.txt`;
  const key = await get(fetchFn, keyLocation);
  if (key.res.status !== 200 || key.body.trim() !== KEY) throw new Skip(`the key file is not live at ${keyLocation}`);

  for (let attempt = 0; ; attempt++) {
    let why, retryAfter = 0;
    try {
      const res = await fetchFn(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json; charset=utf-8" },
        body: JSON.stringify({ host: new URL(site).host, key: KEY, keyLocation, urlList }),
        signal: AbortSignal.timeout(20_000),
      });
      if (res.status === 200 || res.status === 202) return;
      why = `HTTP ${res.status}`;
      // 400 bad request, 403 key rejected, 422 URLs do not match the host: repeating the same request cannot help.
      if (res.status !== 429 && res.status < 500) throw new Skip(`IndexNow refused the submission (${why})`);
      retryAfter = Math.min(Number(res.headers.get("retry-after")) * 1000 || 0, 300_000);
    } catch (e) {
      if (e instanceof Skip) throw e;
      why = e?.message ?? String(e);
    }
    if (attempt >= RETRY_DELAYS_MS.length) throw new Skip(`IndexNow still failing after ${attempt + 1} attempts (${why})`);
    const wait = Math.max(RETRY_DELAYS_MS[attempt], retryAfter);
    log(`  IndexNow: ${why}; retrying in ${wait / 1000}s`);
    await sleep(wait);
  }
}

async function readState(file) {
  try { return JSON.parse(await readFile(file, "utf8")); } catch (e) {
    if (e.code === "ENOENT") return null;
    throw new Skip(`state file ${file} is unreadable (${e.message}); fix or delete it, then run --init`);
  }
}
async function writeState(file, state) {
  await mkdir(path.dirname(path.resolve(file)), { recursive: true });
  await writeFile(`${file}.tmp`, JSON.stringify(state, null, 2) + "\n");
  await rename(`${file}.tmp`, file);
}

export async function run({
  stateFile, init = false, send = false, env = process.env, site = "https://quickqare.in",
  fetchFn = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = console.log,
}) {
  try {
    const saved = await readState(stateFile);
    if (!saved && !init) { log(`indexnow: no baseline at ${stateFile}. Run once with --init. Nothing was sent.`); return "no-baseline"; }
    const { next, added, modified, removed } = await plan({ site, state: init ? {} : saved, fetchFn, log });
    if (init) {
      await writeState(stateFile, next);
      log(`indexnow: baseline of ${Object.keys(next).length} URLs saved. Nothing was sent.`);
      return "initialised";
    }
    const urlList = [...added, ...modified, ...removed];
    for (const [label, list] of [["added", added], ["modified", modified], ["removed", removed]]) for (const u of list) log(`  ${label.padEnd(8)} ${u}`);
    if (!urlList.length) { log("indexnow: no public page changed. Nothing to send."); return "unchanged"; }
    if (!send) { log(`indexnow: dry run, ${urlList.length} URL(s) would be sent. Nothing was sent.`); return "dry-run"; }
    if (env.INDEXNOW_ENABLED !== "true") { log("indexnow: notifications are disabled (INDEXNOW_ENABLED is not 'true'). Nothing was sent."); return "disabled"; }
    await submit({ site, urlList, fetchFn, sleep, log });
    await writeState(stateFile, next);
    log(`indexnow: ${urlList.length} URL(s) accepted.`);
    return "sent";
  } catch (e) {
    log(`indexnow: WARNING: ${e?.message ?? e}. State not advanced; the next run will try again. The website is unaffected.`);
    return "failed";
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const i = args.indexOf("--state");
  const stateFile = i >= 0 ? args[i + 1] : "";
  const unknown = args.filter((a, n) => !["--state", "--init", "--send"].includes(a) && !(i >= 0 && n === i + 1));
  if (!stateFile || stateFile.startsWith("--") || unknown.length || (args.includes("--init") && args.includes("--send"))) {
    console.error("usage: node scripts/indexnow.mjs --state <file> [--init | --send]");
    process.exit(2);
  }
  await run({ stateFile, init: args.includes("--init"), send: args.includes("--send") });
}
