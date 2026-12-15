// @vitest-environment node
// IndexNow notifier against a fake site and a fake endpoint. Nothing here touches the network.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ENDPOINT, KEY, fingerprint, isSubmittable, run } from "./indexnow.mjs";

const SITE = "https://quickqare.in";
const PATHS = ["/", "/category/ac", "/category/mehendi", "/terms", "/contact-us", "/refund-policy"];
const html = (p, text = "hello", extra = "") =>
  `<html><head><title>${p}</title><meta name="description" content="d" />${extra}<link rel="canonical" href="${SITE}${p}" /><script type="module" src="/assets/index-abc.js"></script></head><body><div id="root">${text}</div></body></html>`;

let dir, stateFile, site, posts, responses, sleeps, logs;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "qq-indexnow-"));
  stateFile = path.join(dir, "state.json");
  site = new Map(PATHS.map((p) => [p, { status: 200, body: html(p) }]));
  site.set(`/${KEY}.txt`, { status: 200, body: KEY });
  posts = []; responses = []; sleeps = []; logs = [];
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

let sitemapPaths = null;
const fetchFn = async (url, init = {}) => {
  if (url === ENDPOINT) {
    posts.push(JSON.parse(init.body));
    const r = responses.shift() ?? { status: 200 };
    if (r.throw) throw new Error(r.throw);
    return new Response("", { status: r.status, headers: r.headers });
  }
  const p = new URL(url).pathname;
  if (p === "/sitemap.xml") {
    const list = sitemapPaths ?? [...site.keys()].filter((k) => !k.endsWith(".txt"));
    return new Response(`<?xml version="1.0"?><urlset>${list.map((x) => `<url><loc>${SITE}${x}</loc></url>`).join("")}</urlset>`);
  }
  const hit = site.get(p) ?? { status: 404, body: "nope" };
  return new Response(hit.body, { status: hit.status, headers: hit.headers });
};
const go = (opts = {}) =>
  run({ stateFile, fetchFn, env: { INDEXNOW_ENABLED: "true" }, sleep: async (ms) => { sleeps.push(ms); }, log: (l) => logs.push(l), ...opts });
const init = async () => { sitemapPaths = null; expect(await go({ init: true })).toBe("initialised"); };
const edit = (p, text) => site.set(p, { status: 200, body: html(p, text) });

describe("key file", () => {
  it("is shipped in public/ under its own name, with itself as the content", () => {
    expect(KEY).toMatch(/^[a-f0-9]{32}$/);
    expect(readFileSync(`public/${KEY}.txt`, "utf8").trim()).toBe(KEY);
  });
  it("nothing is sent while the key file is not live", async () => {
    await init();
    edit("/category/ac", "new price");
    site.delete(`/${KEY}.txt`);
    expect(await go({ send: true })).toBe("failed");
    expect(posts).toEqual([]);
  });
});

describe("off by default", () => {
  it("without --send it is a dry run", async () => {
    await init();
    edit("/category/ac", "new price");
    expect(await go()).toBe("dry-run");
    expect(posts).toEqual([]);
  });
  it.each([{}, { INDEXNOW_ENABLED: "" }, { INDEXNOW_ENABLED: "1" }, { INDEXNOW_ENABLED: "false" }])("--send with env %j sends nothing", async (env) => {
    await init();
    edit("/category/ac", "new price");
    expect(await go({ send: true, env })).toBe("disabled");
    expect(posts).toEqual([]);
  });
  it("without a baseline it sends nothing and writes nothing", async () => {
    expect(await go({ send: true })).toBe("no-baseline");
    expect(posts).toEqual([]);
    expect(existsSync(stateFile)).toBe(false);
  });
  it("--init records the live site and sends nothing", async () => {
    await init();
    expect(Object.keys(JSON.parse(readFileSync(stateFile, "utf8")))).toHaveLength(PATHS.length);
    expect(posts).toEqual([]);
  });
});

describe("what is submitted", () => {
  it("only the page that changed", async () => {
    await init();
    edit("/category/ac", "gas refill now 999");
    expect(await go({ send: true })).toBe("sent");
    expect(posts).toEqual([{ host: "quickqare.in", key: KEY, keyLocation: `${SITE}/${KEY}.txt`, urlList: [`${SITE}/category/ac`] }]);
  });
  it("a new page", async () => {
    await init();
    edit("/category/plumbing", "taps");
    expect(await go({ send: true })).toBe("sent");
    expect(posts[0].urlList).toEqual([`${SITE}/category/plumbing`]);
  });
  it.each([404, 410, 301])("a removed page, once it answers %i", async (status) => {
    await init();
    site.delete("/terms");
    edit("/privacy-policy", "keeps the sitemap at six URLs");
    sitemapPaths = [...PATHS.filter((p) => p !== "/terms"), "/privacy-policy"];
    if (status !== 404) site.set("/terms", { status, body: "" });
    expect(await go({ send: true })).toBe("sent");
    expect(posts[0].urlList).toContain(`${SITE}/terms`);
  });
  it("NOT a page that merely dropped out of the sitemap but is still live", async () => {
    await init();
    sitemapPaths = PATHS.filter((p) => p !== "/terms");
    expect(await go({ send: true })).toBe("unchanged");
    expect(posts).toEqual([]);
  });
  it("NOT private, noindex or cross-origin URLs, even if a broken sitemap lists them", async () => {
    await init();
    for (const p of ["/cart", "/bookings/65f1c0", "/profile", "/referral", "/complaints/new"]) edit(p, "private");
    site.set("/hidden", { status: 200, body: html("/hidden", "x", '<meta name="robots" content="noindex" />') });
    sitemapPaths = [...PATHS, "/cart", "/bookings/65f1c0", "/profile", "/referral", "/complaints/new", "/hidden"];
    expect(await go({ send: true })).toBe("unchanged");
    expect(posts).toEqual([]);
  });
  it.each(["https://evil.example/", "http://quickqare.in/", "https://www.quickqare.in/", `${SITE}/?utm_source=x`, `${SITE}/Cart`, "garbage"])("isSubmittable rejects %s", (u) => {
    expect(isSubmittable(u, SITE)).toBe(false);
  });
});

describe("duplicates", () => {
  it("running twice for the same release sends once", async () => {
    await init();
    edit("/category/ac", "new price");
    expect(await go({ send: true })).toBe("sent");
    expect(await go({ send: true })).toBe("unchanged");
    expect(posts).toHaveLength(1);
  });
  it("a rebuild that only changes bundle names or class names is not a change", () => {
    const a = html("/", '<p class="a">Book AC service</p>');
    const b = html("/", '<p class="b c">Book AC service</p>').replace("index-abc.js", "index-xyz.js");
    expect(fingerprint(a)).toBe(fingerprint(b));
    expect(fingerprint(a)).not.toBe(fingerprint(html("/", "<p>Book plumbing</p>")));
  });
});

describe("failures", () => {
  const prepare = async () => { await init(); edit("/category/ac", "new price"); return readFileSync(stateFile, "utf8"); };

  it.each([429, 500, 503])("retries on %i and succeeds", async (status) => {
    await prepare();
    responses = [{ status }, { status: 202 }];
    expect(await go({ send: true })).toBe("sent");
    expect(posts).toHaveLength(2);
    expect(sleeps).toEqual([5000]);
  });
  it("honours Retry-After", async () => {
    await prepare();
    responses = [{ status: 429, headers: { "retry-after": "90" } }, { status: 200 }];
    expect(await go({ send: true })).toBe("sent");
    expect(sleeps).toEqual([90000]);
  });
  it.each([400, 403, 422])("does not retry on %i", async (status) => {
    const before = await prepare();
    responses = [{ status }];
    expect(await go({ send: true })).toBe("failed");
    expect(posts).toHaveLength(1);
    expect(readFileSync(stateFile, "utf8")).toBe(before);
  });
  it("gives up after four attempts, keeps the state, and the next run sends the same URL", async () => {
    const before = await prepare();
    responses = [{ throw: "ECONNRESET" }, { status: 503 }, { status: 503 }, { status: 503 }];
    expect(await go({ send: true })).toBe("failed");
    expect(posts).toHaveLength(4);
    expect(readFileSync(stateFile, "utf8")).toBe(before);
    expect(await go({ send: true })).toBe("sent");
    expect(posts[4].urlList).toEqual([`${SITE}/category/ac`]);
  });
  it("a 5xx from the website aborts the whole run instead of reporting pages as removed", async () => {
    await prepare();
    site.set("/terms", { status: 502, body: "" });
    expect(await go({ send: true })).toBe("failed");
    expect(posts).toEqual([]);
  });
  it("an empty sitemap aborts the run", async () => {
    await prepare();
    sitemapPaths = [];
    expect(await go({ send: true })).toBe("failed");
    expect(posts).toEqual([]);
  });
  it("a corrupt state file aborts the run", async () => {
    writeFileSync(stateFile, "{not json");
    expect(await go({ send: true })).toBe("failed");
    expect(posts).toEqual([]);
  });
});
