// Validates live-merge/quickqare-web together with the (unchanged) live API file using a REAL nginx, in a sandbox laid out
// like production: nginx.conf → include sites-enabled/*, snippets/, certbot-style TLS include files. Never touches /etc.
//   node deploy/nginx/test/run-merge-tests.mjs --nginx /path/to/nginx[.exe]
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, cpSync } from "node:fs";
import https from "node:https";
import { tmpdir } from "node:os";
import path from "node:path";
const args = process.argv.slice(2);
const NGINX = (args.indexOf("--nginx") >= 0 && args[args.indexOf("--nginx") + 1]) || process.env.NGINX_BIN || "nginx";
const HERE = path.resolve("deploy/nginx");
const P = 18443, H = 18080;
let fails = 0, checks = 0;
const ok = (c, m) => { checks++; if (!c) { fails++; console.error("  ✗", m); } else console.log("  ✓", m); };
const work = mkdtempSync(path.join(tmpdir(), "qq-merge-"));
const f = (x) => x.replace(/\\/g, "/");
const conf = path.join(work, "conf"), www = path.join(work, "www");
for (const d of ["conf/sites-enabled", "conf/snippets", "conf/le", "logs", "temp", "www/assets", "www/category", "www/.well-known"]) mkdirSync(path.join(work, d), { recursive: true });
const site = { "index.html": "<html>HOME</html>", "terms.html": "<html>TERMS</html>", "category/ac.html": "<html>AC</html>", "404.html": "<html>NF</html>", "app-shell.html": "<html>PRIV</html>", "robots.txt": "User-agent: *\n", "sitemap.xml": "<urlset/>", "assets/a-1.js": "x", ".release.json": "{}", ".env": "S=1" };
for (const [k, v] of Object.entries(site)) writeFileSync(path.join(www, k), v);
// the live headers snippet, byte-for-byte from the repo copy (identical to production's, checked 15 Dec 2026)
cpSync(path.join(HERE, "snippets/qq-security-headers.conf"), path.join(conf, "snippets/quickqare-security-headers.conf"));
writeFileSync(path.join(conf, "snippets/qq-redirects.map"), '"/category/air-conditioning" "/category/ac";\n');
writeFileSync(path.join(conf, "snippets/qq-gone.map"), '"/category/cakes" 1;\n');
const key = path.join(conf, "le/k.pem"), crt = path.join(conf, "le/c.pem");
const ssl = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", crt, "-days", "2", "-subj", "/CN=quickqare.in", "-addext", "subjectAltName=DNS:quickqare.in,DNS:www.quickqare.in,DNS:api.quickqare.in"]);
if (ssl.status !== 0) { console.error("openssl failed"); process.exit(2); }
writeFileSync(path.join(conf, "le/options.conf"), "ssl_session_cache shared:le_nginx_SSL:10m;\nssl_protocols TLSv1.2 TLSv1.3;\n");
writeFileSync(path.join(conf, "le/dh.pem"), spawnSync("openssl", ["dhparam", "-out", "-", "2048"], { encoding: "utf8" }).stdout || "");
const sub = (s) => s
  .replace(/listen 443 ssl;/g, `listen 127.0.0.1:${P} ssl;`)
  .replace(/listen 80;/g, `listen 127.0.0.1:${H};`)
  .replace(/ssl_certificate_key [^;]*;/g, `ssl_certificate_key ${f(key)};`)
  .replace(/ssl_certificate [^;]*;/g, `ssl_certificate ${f(crt)};`)
  .replace(/include \/etc\/letsencrypt\/options-ssl-nginx\.conf;/g, `include ${f(path.join(conf, "le/options.conf"))};`)
  .replace(/ssl_dhparam [^;]*;/g, `ssl_dhparam ${f(path.join(conf, "le/dh.pem"))};`)
  .replace(/root \/var\/www\/quickqare-web\/dist;/g, `root ${f(www)};`)
  .replace(/include \/etc\/nginx\/snippets\//g, "include snippets/");
const merged = readFileSync(path.join(HERE, "live-merge/quickqare-web"), "utf8");
writeFileSync(path.join(conf, "sites-enabled/quickqare-web"), sub(merged));
writeFileSync(path.join(conf, "sites-enabled/quickqare-api"), sub(readFileSync(path.join(HERE, "live-merge/quickqare-api.live"), "utf8")));
cpSync(path.join(path.dirname(path.resolve(NGINX)), "conf", "mime.types"), path.join(conf, "mime.types"));
writeFileSync(path.join(conf, "nginx.conf"), `worker_processes 1;\nerror_log logs/error.log;\npid logs/nginx.pid;\nevents { worker_connections 64; }\nhttp {\n include mime.types;\n default_type application/octet-stream;\n access_log logs/access.log;\n client_body_temp_path temp/b; proxy_temp_path temp/p; fastcgi_temp_path temp/f; uwsgi_temp_path temp/u; scgi_temp_path temp/s;\n include sites-enabled/quickqare-api;\n include sites-enabled/quickqare-web;\n}\n`);
const ng = (a) => spawnSync(NGINX, ["-p", work + path.sep, "-c", path.join(conf, "nginx.conf"), ...a], { encoding: "utf8" });
console.log("nginx -t"); const t = ng(["-t"]); console.log("  " + (t.stderr || t.stdout).trim().replace(/\n/g, "\n  "));
ok(t.status === 0, "merged web file + unchanged live API file pass nginx -t");
ok(!/warn/i.test(t.stderr), "no nginx warnings");
let proc; const stop = () => { try { ng(["-s", "stop"]); proc?.kill(); } catch {} setTimeout(() => { try { rmSync(work, { recursive: true, force: true }); } catch {} }, 800); };
if (t.status !== 0) { stop(); process.exit(1); }
proc = spawn(NGINX, ["-p", work + path.sep, "-c", path.join(conf, "nginx.conf")], { stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const get = (host, p, method = "GET", headers = {}) => new Promise((res, rej) => { const r = https.request({ host: "127.0.0.1", port: P, path: p, method, headers: { host, "accept-encoding": "gzip", ...headers }, rejectUnauthorized: false, servername: host }, (x) => { let b = ""; x.on("data", (d) => (b += d)); x.on("end", () => res({ s: x.statusCode, h: x.headers, b })); }); r.on("error", rej); r.end(); });
const W = "quickqare.in";
const cases = [["/", 200], ["/terms", 200], ["/category/ac", 200], ["/nope", 404], ["/terms/", 301], ["/index.html", 301], ["/terms.html", 404], ["/category/air-conditioning", 301], ["/category/cakes", 410], ["/cart", 200], ["/api/anything", 404], ["/.env", 404], ["/.release.json", 404], ["/.well-known/assetlinks.json", 404], ["/robots.txt", 200], ["/sitemap.xml", 200], ["/assets/a-1.js", 200]];
console.log("\napex site");
for (const [p, s] of cases) { const r = await get(W, p); ok(r.s === s, `${p} → ${r.s} (want ${s})`); }
let r = await get(W, "/nope"); ok(/noindex/.test(r.h["x-robots-tag"] || ""), "404 is noindex"); ok(/default-src 'self'/.test(r.h["content-security-policy"] || ""), "live CSP present on the 404");
r = await get(W, "/cart"); ok(/noindex/.test(r.h["x-robots-tag"] || ""), "private route noindex");
r = await get(W, "/assets/a-1.js"); ok(/immutable/.test(r.h["cache-control"] || ""), "assets immutable");
r = await get(W, "/terms"); ok(r.h["cache-control"] === "no-cache", "HTML no-cache"); ok(!/nginx\/\d/.test(r.h.server || ""), "server version hidden");
r = await get("www.quickqare.in", "/terms?x=1"); ok(r.s === 301 && r.h.location === "https://quickqare.in/terms?x=1", "www → apex in one hop, query kept");
console.log("\nport 80 (unchanged certbot block)");
const h80 = await new Promise((res) => { import("node:http").then(({ default: http }) => http.get({ host: "127.0.0.1", port: H, path: "/x", headers: { host: W } }, (x) => res(x))); });
ok(h80.statusCode === 301 && h80.headers.location === "https://quickqare.in/x", `http://quickqare.in → ${h80.statusCode} ${h80.headers.location}`);
console.log("\nAPI host untouched");
r = await get("api.quickqare.in", "/api/services"); ok(r.s === 502, "API vhost still proxies (502 because no backend in the sandbox)");
const apiSrc = readFileSync(path.join(HERE, "live-merge/quickqare-api.live"), "utf8");
ok(!/Upgrade|http2|client_max_body_size|maintenance|gzip/.test(apiSrc), "API file has no new directives (kept byte-for-byte as production)");
stop();
console.log(`\n${checks - fails}/${checks} checks passed`); process.exit(fails ? 1 : 0);
