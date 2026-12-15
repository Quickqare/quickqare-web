// Local stand-in for the production web server (nginx — see deploy/nginx.web.conf.example).
// It applies the SAME routing rules so redirects, status codes and robots headers can be tested without nginx:
//
//   www host                → 301 to the apex
//   X-Forwarded-Proto: http → 301 to https
//   /path/ (trailing slash) → 301 to /path        (query string kept)
//   /index.html             → 301 to /
//   /page   → page.html     (200)   /  → index.html
//   /cart /bookings /profile /complaints /referral (+ sub-paths) → app-shell.html (200, X-Robots-Tag: noindex, nofollow)
//   /api/*  → 404 JSON      (the website host has no API; with --api-proxy it is forwarded for local testing only)
//   anything else → 404.html with status 404 and X-Robots-Tag: noindex
//
//   node scripts/serve-dist.mjs --dir dist --port 4181 [--api-proxy https://api.quickqare.in]
// Tracking parameters (utm_*, gclid, …) are never redirected away, so attribution survives.

import http from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import zlib from "node:zlib";

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf("--" + n); return i >= 0 ? args[i + 1] : d; };
const ROOT = path.resolve(opt("dir", "dist"));
const PORT = Number(opt("port", "4181"));
const API_PROXY = opt("api-proxy", "");
const APEX = opt("apex", "");   // set to e.g. quickqare.in to emulate www→apex redirects
const PRIVATE = /^\/(cart|bookings|profile|complaints|referral)(\/|$)/;

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".avif": "image/avif",
  ".json": "application/json; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml; charset=utf-8",
  ".woff2": "font/woff2", ".ico": "image/x-icon",
};
const COMPRESSIBLE = /^(\.html|\.js|\.css|\.svg|\.json|\.txt|\.xml)$/;

function send(req, res, status, file, extra = {}) {
  const ext = path.extname(file);
  const headers = { "content-type": TYPES[ext] ?? "application/octet-stream", ...extra };
  return readFile(file).then((buf) => {
    if (COMPRESSIBLE.test(ext) && /\bgzip\b/.test(req.headers["accept-encoding"] ?? "")) {
      buf = zlib.gzipSync(buf);
      headers["content-encoding"] = "gzip";
      headers["vary"] = "Accept-Encoding";
    }
    headers["content-length"] = buf.length;
    res.writeHead(status, headers);
    res.end(req.method === "HEAD" ? undefined : buf);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://local");
    const host = (req.headers.host ?? "").split(":")[0];
    const search = url.search;

    if (APEX && host === "www." + APEX) { res.writeHead(301, { location: `https://${APEX}${url.pathname}${search}` }); return res.end(); }
    if (req.headers["x-forwarded-proto"] === "http") { res.writeHead(301, { location: `https://${APEX || host}${url.pathname}${search}` }); return res.end(); }

    let p = url.pathname;
    if (p.length > 1 && p.endsWith("/")) { res.writeHead(301, { location: p.replace(/\/+$/, "") + search }); return res.end(); }
    if (p === "/index.html") { res.writeHead(301, { location: "/" + search }); return res.end(); }

    if (p.startsWith("/api/")) {
      if (API_PROXY) {
        const r = await fetch(API_PROXY + p + search, { method: req.method });
        const b = Buffer.from(await r.arrayBuffer());
        res.writeHead(r.status, { "content-type": r.headers.get("content-type") ?? "application/json" });
        return res.end(b);
      }
      res.writeHead(404, { "content-type": "application/json", "x-robots-tag": "noindex" });
      return res.end('{"success":false,"message":"Not found"}');
    }

    // Real files first (assets, robots.txt, sitemap.xml, images).
    const safe = path.normalize(decodeURIComponent(p)).replace(/^([/\\])+/, "");
    const direct = path.join(ROOT, safe);
    const isHtml = /\.html$/i.test(p);
    if (!isHtml && direct.startsWith(ROOT) && existsSync(direct) && statSync(direct).isFile()) {
      const immutable = p.startsWith("/assets/") || p.startsWith("/img/"); // both are content-hashed
      const cache = immutable ? "public, max-age=31536000, immutable"
        : /^\/(robots\.txt|sitemap\.xml)$/.test(p) ? "public, max-age=3600"
        : "public, max-age=604800";
      return send(req, res, 200, direct, { "cache-control": cache });
    }

    if (PRIVATE.test(p)) return send(req, res, 200, path.join(ROOT, "app-shell.html"), { "cache-control": "no-cache", "x-robots-tag": "noindex, nofollow" });

    const page = p === "/" ? path.join(ROOT, "index.html") : path.join(ROOT, safe + ".html");
    // Linux file names are case-sensitive: /Terms is a different (missing) URL from /terms.
    if (!isHtml && p === p.toLowerCase() && page.startsWith(ROOT) && existsSync(page)) return send(req, res, 200, page, { "cache-control": "no-cache" });

    return send(req, res, 404, path.join(ROOT, "404.html"), { "cache-control": "no-cache", "x-robots-tag": "noindex" });
  } catch (e) {
    res.writeHead(500, { "content-type": "text/plain" });
    res.end("server error: " + e.message);
  }
});
server.listen(PORT, "127.0.0.1", () => console.log(`serving ${ROOT} on http://127.0.0.1:${PORT}`));
