// Writes dist/.release.json: identity + content fingerprint of a build.
//   node scripts/release-manifest.mjs --dir dist --id <release id> [--sha <git sha>] [--reason <text>]
// The content hash covers every file except the manifest itself, so two builds of the same content compare equal
// (the scheduled rebuild then skips the deployment instead of creating a pointless release).
// .release.json is a dot-file: nginx never serves dot-files (see deploy/nginx.web.conf.example).
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const args = process.argv.slice(2);
const opt = (n, d = "") => { const i = args.indexOf("--" + n); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const DIR = path.resolve(opt("dir", "dist"));
const ID = opt("id");
if (!/^[A-Za-z0-9][A-Za-z0-9._-]{5,79}$/.test(ID)) {
  console.error("--id must be 6–80 characters of [A-Za-z0-9._-]");
  process.exit(1);
}

const entries = await readdir(DIR, { recursive: true, withFileTypes: true });
const files = entries
  .filter((e) => e.isFile())
  .map((e) => path.join(e.parentPath ?? e.path, e.name))
  .filter((f) => path.basename(f) !== ".release.json")
  .sort();
const h = createHash("sha256");
for (const f of files) h.update(path.relative(DIR, f).replace(/\\/g, "/")).update("\0").update(await readFile(f)).update("\0");
const sitemap = await readFile(path.join(DIR, "sitemap.xml"), "utf8").catch(() => "");
const manifest = {
  id: ID,
  contentHash: h.digest("hex"),
  commit: opt("sha"),
  reason: opt("reason").slice(0, 200),
  builtAt: new Date().toISOString(),
  files: files.length,
  sitemapUrls: (sitemap.match(/<loc>/g) || []).length,
};
await writeFile(path.join(DIR, ".release.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`[release] ${ID}: ${manifest.files} files, ${manifest.sitemapUrls} sitemap URLs, content ${manifest.contentHash.slice(0, 12)}`);
