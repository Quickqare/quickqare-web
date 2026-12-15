// Validates deploy/nginx/quickqare.conf.candidate with a REAL nginx in an isolated sandbox, then drives it over HTTP/HTTPS.
//
//   node deploy/nginx/test/run-nginx-tests.mjs --nginx /path/to/nginx[.exe]
//   (or set NGINX_BIN)
//
// The sandbox is a temp directory: its own prefix, logs, pid file, self-signed certificate, a fixture website and a fake
// Node "backend" (plain JSON + a WebSocket-style upgrade echo). It listens on 127.0.0.1:18080/18443 only and never reads or
// writes /etc/nginx. The candidate file is used UNMODIFIED except for the environment-specific lines it cannot keep in a
// sandbox: listen ports, certificate paths, the web/maintenance roots and the upstream port. Those substitutions are
// asserted below so the test cannot silently test a different file.
//
// Production parity: run it with the same nginx version production reports (nginx/1.30.7 on 15 Dec 2026).

import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, cpSync, existsSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";

const args = process.argv.slice(2);
const opt = (n, d = "") => { const i = args.indexOf("--" + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const NGINX = opt("nginx", process.env.NGINX_BIN || "nginx");
const CANDIDATE = path.resolve(opt("conf", "deploy/nginx/quickqare.conf.candidate"));
const SNIPPETS = path.resolve("deploy/nginx/snippets");
const HTTP_PORT = 18080, HTTPS_PORT = 18443, API_PORT = 14000;

let fails = 0, checks = 0;
const ok = (c, m) => { checks++; if (!c) { fails++; console.error("  ✗", m); } };
const section = (t) => console.log("\n" + t);

const work = mkdtempSync(path.join(tmpdir(), "qq-nginx-"));
const prefix = path.join(work, "prefix");
const conf = path.join(prefix, "conf");
for (const d of ["conf/snippets", "logs", "temp", "www/assets", "www/img", "www/og", "www/category", "www/.well-known", "maint"]) mkdirSync(path.join(prefix, d), { recursive: true });
const www = path.join(prefix, "www");

// ── sandbox website ────────────────────────────────────────────────────────────────────────────
const BIG = "x".repeat(20000);
const site = {
  "index.html": "<html><h1>HOME</h1>" + BIG + "</html>",
  "terms.html": "<html><h1>TERMS</h1></html>",
  "category/ac.html": "<html><h1>AC</h1></html>",
  "404.html": '<html><meta name="robots" content="noindex">NOT FOUND SHELL</html>',
  "app-shell.html": '<html><meta name="robots" content="noindex, nofollow">PRIVATE SHELL</html>',
  "robots.txt": "User-agent: *\nAllow: /\nSitemap: https://quickqare.in/sitemap.xml\n",
  "sitemap.xml": '<?xml version="1.0" encoding="UTF-8"?><urlset>' + "<url><loc>https://quickqare.in/</loc></url>".repeat(60) + "</urlset>",
  "assets/app-abc123.js": "console.log('app');" + BIG,
  "img/x-400.abcd1234.webp": "RIFFxxxxWEBP",
  "og/card.jpg": "JPEG",
  "favicon.svg": "<svg xmlns='http://www.w3.org/2000/svg'/>",
  ".release.json": '{"id":"secret-release"}',
  ".env": "SECRET=1",
  ".well-known/assetlinks.json": "[]",
};
for (const [f, body] of Object.entries(site)) { mkdirSync(path.dirname(path.join(www, f)), { recursive: true }); writeFileSync(path.join(www, f), body); }
writeFileSync(path.join(prefix, "maint/index.html"), "WE WILL BE RIGHT BACK");

// ── snippets (copied; sandbox maps get sample rules so the map mechanism is exercised) ────────────
const snippetFor = (name) => readFileSync(path.join(SNIPPETS, name), "utf8");
writeFileSync(path.join(conf, "snippets/qq-security-headers.conf"), snippetFor("qq-security-headers.conf"));
writeFileSync(path.join(conf, "snippets/qq-api-proxy.conf"), snippetFor("qq-api-proxy.conf").replace("127.0.0.1:4000", `127.0.0.1:${API_PORT}`));
writeFileSync(path.join(conf, "snippets/qq-redirects.map"), '"/category/air-conditioning" "/category/ac";\n');
writeFileSync(path.join(conf, "snippets/qq-gone.map"), '"/category/cakes" 1;\n');

// ── certificate ─────────────────────────────────────────────────────────────────────────────────
const key = path.join(conf, "test.key"), crt = path.join(conf, "test.crt");
const ssl = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", crt, "-days", "2", "-subj", "/CN=quickqare.in", "-addext", "subjectAltName=DNS:quickqare.in,DNS:www.quickqare.in,DNS:api.quickqare.in"], { encoding: "utf8" });
if (ssl.status !== 0) { console.error("openssl failed:", ssl.stderr); process.exit(2); }

// ── the candidate, with ONLY the sandbox substitutions (each asserted) ─────────────────────────────
let cand = readFileSync(CANDIDATE, "utf8");
const subs = [
  [/listen 80;/g, `listen 127.0.0.1:${HTTP_PORT};`],
  [/listen 443 ssl http2;/g, `listen 127.0.0.1:${HTTPS_PORT} ssl http2;`],
  [/ssl_certificate\s+\/etc\/letsencrypt[^;]*;/g, `ssl_certificate ${crt.replace(/\\/g, "/")};`],
  [/ssl_certificate_key\s+\/etc\/letsencrypt[^;]*;/g, `ssl_certificate_key ${key.replace(/\\/g, "/")};`],
  [/root \/var\/www\/quickqare-web\/dist;/g, `root ${www.replace(/\\/g, "/")};`],
  [/root \/var\/www\/quickqare-maintenance;/g, `root ${path.join(prefix, "maint").replace(/\\/g, "/")};`],
  [/include \/etc\/nginx\/snippets\//g, "include snippets/"],
];
for (const [re, to] of subs) { ok(re.test(cand), `candidate contains ${re}`); re.lastIndex = 0; cand = cand.replace(re, to); }
writeFileSync(path.join(conf, "candidate.conf"), cand);
cpSync(path.join(path.dirname(path.resolve(NGINX)), "conf", "mime.types"), path.join(conf, "mime.types"));
const mainConf = `worker_processes 1;
error_log logs/error.log;
pid logs/nginx.pid;
events { worker_connections 256; }
http {
  include mime.types;
  default_type application/octet-stream;
  access_log logs/access.log;
  client_body_temp_path temp/body; proxy_temp_path temp/proxy; fastcgi_temp_path temp/fcgi; uwsgi_temp_path temp/uwsgi; scgi_temp_path temp/scgi;
  include candidate.conf;
}
`;
writeFileSync(path.join(conf, "nginx.conf"), mainConf);

const ng = (a) => spawnSync(NGINX, ["-p", prefix + path.sep, "-c", path.join(conf, "nginx.conf"), ...a], { encoding: "utf8" });

section("nginx -t");
const v = spawnSync(NGINX, ["-v"], { encoding: "utf8" });
console.log("  " + (v.stderr || v.stdout).trim());
const t = ng(["-t"]);
console.log("  " + (t.stderr || t.stdout).trim().split("\n").join("\n  "));
ok(t.status === 0, "nginx -t accepts the candidate configuration");
if (t.status !== 0) { cleanup(); process.exit(1); }

// ── fake backend ─────────────────────────────────────────────────────────────────────────────────
const services = JSON.stringify({ success: true, services: Array.from({ length: 850 }, (_, i) => ({ _id: "id" + i, name: "Service " + i, price: 100 + i, description: "lorem ipsum ".repeat(20) })) });
const api = http.createServer((req, res) => {
  const u = req.url.split("?")[0];
  if (u === "/health") { res.writeHead(200, { "content-type": "application/json" }); return res.end('{"ok":true}'); }
  if (u === "/api/services") { res.writeHead(200, { "content-type": "application/json; charset=utf-8", vary: "Origin" }); return res.end(services); }
  if (u === "/api/auth/me") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ user: { name: "x".repeat(4000) } })); }
  if (u === "/api/emergency") { res.writeHead(503, { "content-type": "application/json" }); return res.end('{"success":false,"code":"LOCKDOWN"}'); }
  res.writeHead(404, { "content-type": "application/json" }); res.end('{"success":false}');
});
api.on("upgrade", (req, socket) => {
  const accept = createHash("sha1").update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  socket.on("data", (d) => socket.write(d)); // byte echo is enough to prove the tunnel stays open
  socket.on("error", () => {});
});
const sockets = new Set();
api.on("connection", (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
await new Promise((r) => api.listen(API_PORT, "127.0.0.1", r));

let proc;
function cleanup() {
  try { ng(["-s", "stop"]); } catch { /* ignore */ }
  try { proc?.kill(); } catch { /* ignore */ }
  try { api.close(); } catch { /* ignore */ }
  setTimeout(() => { try { rmSync(work, { recursive: true, force: true }); } catch { /* windows locks */ } }, 800);
}
proc = spawn(NGINX, ["-p", prefix + path.sep, "-c", path.join(conf, "nginx.conf")], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 1200));

// ── tiny client (no redirect following, Host override, optional gzip) ──────────────────────────────
function req(host, p, { tlsOn = true, headers = {}, method = "GET", gzip = false } = {}) {
  return new Promise((resolve, reject) => {
    const mod = tlsOn ? https : http;
    const r = mod.request({ host: "127.0.0.1", port: tlsOn ? HTTPS_PORT : HTTP_PORT, path: p, method, rejectUnauthorized: false, servername: host, headers: { Host: host, ...(gzip ? { "Accept-Encoding": "gzip" } : {}), ...headers } }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    r.setTimeout(6000, () => r.destroy(new Error(`timeout: ${method} ${host}${p}`)));
    r.on("error", reject);
    r.end();
  });
}
const WEB = "quickqare.in", API = "api.quickqare.in";
const SEC = ["x-frame-options", "x-content-type-options", "referrer-policy", "permissions-policy", "strict-transport-security", "content-security-policy"];
const live = readFileSync(path.join(SNIPPETS, "qq-security-headers.conf"), "utf8");
const hasSec = (h) => SEC.every((k) => h[k]);

try {
  section("HTTP → HTTPS and www → apex (one hop, query kept)");
  let r = await req(WEB, "/terms?utm_source=news&gclid=1", { tlsOn: false });
  ok(r.status === 301 && r.headers.location === "https://quickqare.in/terms?utm_source=news&gclid=1", `http://quickqare.in → ${r.status} ${r.headers.location}`);
  r = await req("www.quickqare.in", "/category/ac?utm_campaign=x", { tlsOn: false });
  ok(r.status === 301 && r.headers.location === "https://quickqare.in/category/ac?utm_campaign=x", `http://www → ${r.status} ${r.headers.location}`);
  r = await req("www.quickqare.in", "/terms", { tlsOn: true });
  ok(r.status === 301 && r.headers.location === "https://quickqare.in/terms", `https://www → ${r.status} ${r.headers.location}`);
  r = await req(API, "/api/services", { tlsOn: false });
  ok(r.status === 301 && r.headers.location === "https://api.quickqare.in/api/services", `http://api → ${r.status} ${r.headers.location}`);

  section("Pages, security headers, caching");
  r = await req(WEB, "/");
  ok(r.status === 200 && r.body.toString().includes("<h1>HOME</h1>"), "/ → 200 home");
  ok(hasSec(r.headers), "/ keeps every security header");
  ok(r.headers["content-security-policy"] === live.match(/Content-Security-Policy "([^"]+)"/)[1], "/ sends the CSP unchanged");
  ok(/no-cache/.test(r.headers["cache-control"] || ""), "HTML is revalidated (no-cache)");
  for (const p of ["/terms", "/category/ac"]) { r = await req(WEB, p); ok(r.status === 200 && hasSec(r.headers), `${p} → 200 with security headers`); }
  r = await req(WEB, "/terms?utm_source=x&fbclid=y");
  ok(r.status === 200, "tracking parameters on a page are served, not redirected");
  r = await req(WEB, "/assets/app-abc123.js", { gzip: true });
  ok(r.status === 200 && r.headers["cache-control"] === "public, max-age=31536000, immutable", "hashed asset: immutable for a year");
  ok(r.headers["content-encoding"] === "gzip" && gunzipSync(r.body).toString().startsWith("console.log"), "hashed asset is gzip-compressed (and decodes)");
  ok(hasSec(r.headers), "assets keep the security headers (include snippet)");
  r = await req(WEB, "/img/x-400.abcd1234.webp");
  ok(r.status === 200 && /immutable/.test(r.headers["cache-control"]), "optimised image: immutable");
  r = await req(WEB, "/robots.txt");
  ok(r.status === 200 && /text\/plain/.test(r.headers["content-type"]) && /max-age=3600/.test(r.headers["cache-control"]), "robots.txt: text/plain, 1 h");
  r = await req(WEB, "/sitemap.xml", { gzip: true });
  ok(r.status === 200 && /xml/.test(r.headers["content-type"]) && /max-age=3600/.test(r.headers["cache-control"]) && r.headers["content-encoding"] === "gzip", "sitemap.xml: XML, 1 h, gzip");
  r = await req(WEB, "/", { gzip: true });
  ok(r.headers["content-encoding"] === "gzip" && r.headers.vary?.includes("Accept-Encoding"), "HTML is gzip-compressed with Vary");

  section("URL normalisation");
  r = await req(WEB, "/terms/?utm_source=x");
  ok(r.status === 301 && r.headers.location === "https://quickqare.in/terms?utm_source=x", `/terms/?utm → ${r.status} ${r.headers.location}`);
  r = await req(WEB, "/index.html");
  ok(r.status === 301 && r.headers.location === "https://quickqare.in/", `/index.html → ${r.status} ${r.headers.location}`);
  for (const p of ["/terms.html", "/category/ac.html", "/404.html", "/app-shell.html"]) { r = await req(WEB, p); ok(r.status === 404, `${p} is not directly reachable (${r.status})`); }
  r = await req(WEB, "/Terms");
  // Linux file names are case-sensitive (production). A Windows sandbox is not, so this one is only asserted on Linux.
  if (process.platform !== "win32") ok(r.status === 404, `/Terms (wrong case) → ${r.status}`);

  section("Real 404s, private routes, API on the web host");
  for (const p of ["/nope", "/category/zzz", "/category", "/wp-login.php", "/a/b/c"]) {
    r = await req(WEB, p);
    ok(r.status === 404 && /noindex/.test(r.headers["x-robots-tag"] || "") && r.body.toString().includes("NOT FOUND SHELL") && hasSec(r.headers), `${p} → 404 + noindex + shell + security headers (${r.status})`);
  }
  for (const p of ["/cart", "/bookings", "/bookings/65f1c0aabbccddeeff001122", "/profile", "/complaints", "/complaints/new", "/referral"]) {
    r = await req(WEB, p);
    ok(r.status === 200 && r.headers["x-robots-tag"] === "noindex, nofollow" && r.body.toString().includes("PRIVATE SHELL") && hasSec(r.headers) && /no-cache/.test(r.headers["cache-control"]), `${p} → 200 shell, X-Robots-Tag noindex, nofollow, security headers`);
    ok(!r.body.toString().includes("65f1c0aa"), `${p}: URL id not echoed`);
  }
  r = await req(WEB, "/api/services");
  ok(r.status === 404 && /json/.test(r.headers["content-type"]) && !r.body.toString().includes("HOME"), `/api/services on the web host → ${r.status} JSON (never the website)`);

  section("Dot-files and .well-known");
  for (const p of ["/.release.json", "/.env", "/.git/config"]) { r = await req(WEB, p); ok(r.status === 404 && !r.body.toString().includes("SECRET") && !r.body.toString().includes("secret-release"), `${p} → ${r.status} (never served)`); }
  r = await req(WEB, "/.well-known/assetlinks.json");
  ok(r.status === 200 && r.body.toString() === "[]", "/.well-known/ files are served");
  r = await req(WEB, "/.well-known/missing.json");
  ok(r.status === 404, "missing /.well-known file → 404, not the SPA");

  section("Redirect and 410 maps (sandbox rules)");
  r = await req(WEB, "/category/air-conditioning");
  ok(r.status === 301 && r.headers.location === "https://quickqare.in/category/ac", `mapped redirect → ${r.status} ${r.headers.location}`);
  r = await req(WEB, "/category/cakes");
  ok(r.status === 410 && r.body.toString().includes("permanently removed") && /noindex/.test(r.headers["x-robots-tag"] || "") && hasSec(r.headers), `mapped gone → ${r.status} robots=${r.headers["x-robots-tag"]}`);

  section("API host");
  r = await req(API, "/api/services", { gzip: true });
  ok(r.status === 200 && r.headers["content-encoding"] === "gzip", "public catalogue is gzip-compressed");
  ok(r.headers.vary?.includes("Accept-Encoding") && r.headers.vary?.includes("Origin"), `Vary keeps Origin and adds Accept-Encoding (${r.headers.vary})`);
  const plain = gunzipSync(r.body).toString();
  ok(plain.length > 200000 && r.body.length < plain.length / 8, `256 KB-class JSON shrinks (${plain.length} → ${r.body.length} bytes)`);
  ok(JSON.parse(plain).success === true, "compressed body decodes to the original JSON");
  r = await req(API, "/api/services", { gzip: false });
  ok(r.status === 200 && !r.headers["content-encoding"], "no compression when the client does not ask for it");
  r = await req(API, "/api/auth/me", { gzip: true });
  ok(r.status === 200 && !r.headers["content-encoding"], "authenticated responses are NOT compressed");
  r = await req(API, "/api/emergency", { gzip: true });
  ok(r.status === 503 && JSON.parse(r.body.toString()).code === "LOCKDOWN", "the app's own 503 JSON passes through untouched");
  r = await req(API, "/health");
  ok(r.status === 200, "/health reaches the backend");

  section("WebSocket compatibility (Socket.IO upgrade through the API host)");
  const wsKey = "dGhlIHNhbXBsZSBub25jZQ==";
  const reply = await new Promise((resolve, reject) => {
    const s = tls.connect({ host: "127.0.0.1", port: HTTPS_PORT, servername: API, rejectUnauthorized: false }, () => {
      s.write(`GET /socket.io/?EIO=4&transport=websocket HTTP/1.1\r\nHost: ${API}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${wsKey}\r\nSec-WebSocket-Version: 13\r\nOrigin: https://quickqare.in\r\n\r\n`);
    });
    let buf = "", sent = false;
    s.on("data", (d) => {
      buf += d.toString("latin1");
      if (!sent && buf.includes("\r\n\r\n")) { sent = true; s.write("hello-through-nginx"); }
      if (sent && buf.includes("hello-through-nginx")) { s.destroy(); resolve(buf); }
    });
    s.on("error", reject);
    setTimeout(() => { s.destroy(); reject(new Error("timeout")); }, 4000);
  });
  ok(/^HTTP\/1\.1 101/.test(reply), "upgrade request gets 101 Switching Protocols");
  ok(reply.includes("hello-through-nginx"), "the tunnel stays open and relays bytes both ways");

  section("Maintenance page when the backend is down (502/504 only)");
  for (const s of sockets) s.destroy(); // nginx keeps idle/upgraded upstream connections open; close them so the server really stops
  await new Promise((r) => api.close(r));
  r = await req(API, "/api/auth/me");
  ok(r.status === 503 && r.body.toString().includes("WE WILL BE RIGHT BACK") && r.headers["retry-after"] === "30", `backend down → ${r.status} maintenance page with Retry-After`);
} finally {
  cleanup();
}
console.log(`\n${checks - fails}/${checks} nginx checks passed`);
process.exit(fails ? 1 : 0);
