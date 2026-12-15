// HTTP-level tests of the routing rules (status codes, redirects, robots headers, caching) using the local
// stand-in for nginx. deploy/nginx.web.conf.example is written to produce the same results.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "qq-dist-"));
const PORT = 4890 + Math.floor(Math.random() * 90);
const base = `http://127.0.0.1:${PORT}`;
let proc;

beforeAll(async () => {
  const w = (f, body) => { mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); writeFileSync(path.join(dir, f), body); };
  w("index.html", "<html>HOME</html>");
  w("terms.html", "<html>TERMS</html>");
  w("category/ac.html", "<html>AC</html>");
  w("404.html", "<html>NOT FOUND SHELL</html>");
  w("app-shell.html", '<html><meta name="robots" content="noindex, nofollow">SHELL</html>');
  w("robots.txt", "User-agent: *\nAllow: /\n");
  w("sitemap.xml", '<?xml version="1.0"?><urlset/>');
  w("assets/app-abc.js", "console.log(1)");
  w("img/x-400.abcd1234.webp", "RIFF");
  proc = spawn(process.execPath, ["scripts/serve-dist.mjs", "--dir", dir, "--port", String(PORT)], { stdio: "ignore" });
  for (let i = 0; i < 40; i++) {
    try { await fetch(base + "/"); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  throw new Error("server did not start");
});
afterAll(() => proc?.kill());

const get = (p, init = {}) => fetch(base + p, { redirect: "manual", ...init });

describe("HTTP status codes", () => {
  it.each(["/", "/terms", "/category/ac"])("%s → 200 HTML", async (p) => {
    const r = await get(p);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toMatch(/text\/html/);
  });
  it.each(["/nope", "/category/zzz", "/category", "/wp-login.php", "/.env", "/terms.html", "/Terms", "/api/services", "/a/b/c"])("%s → 404 + noindex", async (p) => {
    const r = await get(p);
    expect(r.status).toBe(404);
    expect(r.headers.get("x-robots-tag")).toMatch(/noindex/);
    expect(await r.text()).not.toContain("HOME");
  });
  it("the 404 body is the client-only shell, never the home page", async () => {
    expect(await (await get("/nope")).text()).toContain("NOT FOUND SHELL");
  });
  it.each(["/cart", "/bookings", "/bookings/65f1c0aabbccddeeff001122", "/profile", "/complaints", "/complaints/new", "/referral"])("%s → 200 shell with X-Robots-Tag noindex, nofollow", async (p) => {
    const r = await get(p);
    expect(r.status).toBe(200);
    expect(r.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    const t = await r.text();
    expect(t).toContain("SHELL");
    expect(t).not.toContain("65f1c0aa");
  });
});

describe("redirects (permanent, single hop, query kept)", () => {
  it("trailing slash → 301 to the slashless URL", async () => {
    const r = await get("/terms/");
    expect([r.status, r.headers.get("location")]).toEqual([301, "/terms"]);
  });
  it("keeps tracking parameters so attribution survives", async () => {
    const r = await get("/terms/?utm_source=news&gclid=1");
    expect([r.status, r.headers.get("location")]).toEqual([301, "/terms?utm_source=news&gclid=1"]);
  });
  it("tracking parameters on the canonical URL are NOT redirected", async () => {
    expect((await get("/terms?utm_source=news&gclid=1")).status).toBe(200);
  });
  it("/index.html → /", async () => {
    const r = await get("/index.html");
    expect([r.status, r.headers.get("location")]).toEqual([301, "/"]);
  });
  it("plain http (behind the proxy) → one hop to https", async () => {
    const r = await get("/terms", { headers: { "x-forwarded-proto": "http" } });
    expect(r.status).toBe(301);
    expect(r.headers.get("location")).toMatch(/^https:\/\/.+\/terms$/);
  });
});

describe("crawler files and caching", () => {
  it("robots.txt is text/plain and not the SPA", async () => {
    const r = await get("/robots.txt");
    expect(r.headers.get("content-type")).toMatch(/text\/plain/);
    expect(await r.text()).toContain("User-agent");
  });
  it("sitemap.xml is XML and not the SPA", async () => {
    const r = await get("/sitemap.xml");
    expect(r.headers.get("content-type")).toMatch(/xml/);
    expect((await r.text()).startsWith("<?xml")).toBe(true);
  });
  it("hashed assets and optimised images are immutable for a year; HTML is revalidated", async () => {
    expect((await get("/assets/app-abc.js")).headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect((await get("/img/x-400.abcd1234.webp")).headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect((await get("/terms")).headers.get("cache-control")).toBe("no-cache");
  });
  it("gzip is offered for text", async () => {
    const r = await get("/terms", { headers: { "accept-encoding": "gzip" } });
    expect(r.headers.get("content-encoding")).toBe("gzip");
  });
});
