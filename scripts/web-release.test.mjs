// Behavioural tests of deploy/web-release.sh in a throwaway directory (never touches a real server).
// On Linux (CI) the real symlink + rename(2) switch runs; on a Windows developer PC (no symlink privilege) the
// script's test-only copy mode is used, so the LOGIC (validation, state, rollback, pruning, locking) is tested everywhere
// and the atomic switch is additionally exercised in CI.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const SCRIPT = path.resolve("deploy/web-release.sh").replace(/\\/g, "/");
const TEST_MODE = process.platform === "win32" ? { WEB_RELEASE_TEST_NO_SYMLINKS: "1" } : {};
const bash = (args, root, env = {}) =>
  spawnSync("bash", [SCRIPT, ...args], { env: { ...process.env, WEB_ROOT: root.replace(/\\/g, "/"), ...TEST_MODE, ...env }, encoding: "utf8" });

let root;
beforeEach(() => { root = mkdtempSync(path.join(tmpdir(), "qq-web-")); });
afterEach(() => { try { rmSync(root, { recursive: true, force: true }); } catch { /* windows file locks */ } });

const w = (dir, f, body) => { mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); writeFileSync(path.join(dir, f), body); };

/** A minimal but valid release. `over` mutates it to create broken variants. */
function makeRelease(id, over = {}) {
  const dir = path.join(root, "releases", id + ".incoming");
  const sm = '<?xml version="1.0" encoding="UTF-8"?><urlset>' + Array.from({ length: 6 }, (_, i) => `<url><loc>https://quickqare.in/p${i}</loc></url>`).join("") + "</urlset>";
  const files = {
    "index.html": `<!DOCTYPE html><html><head><link rel="canonical" href="https://quickqare.in/" /><script type="module" src="/assets/app-1.js"></script></head><body><div id="root" data-prerendered="true"><h1>Home ${id}</h1></div></body></html>`,
    "404.html": '<html><meta name="robots" content="noindex, follow"></html>',
    "app-shell.html": '<html><meta name="robots" content="noindex, nofollow"></html>',
    "robots.txt": "User-agent: *\nAllow: /\n",
    "sitemap.xml": sm,
    "assets/app-1.js": "console.log(1)",
    ".release.json": JSON.stringify({ id }),
    ...over,
  };
  for (const [f, body] of Object.entries(files)) if (body !== null) w(dir, f, body);
  return dir;
}
const live = (f = "index.html") => readFileSync(path.join(root, "dist", f), "utf8");
const state = (n) => (existsSync(path.join(root, n)) ? readFileSync(path.join(root, n), "utf8").trim() : null);
const deploy = (id, over, env) => { bash(["prepare", id], root); makeRelease(id, over); return bash(["activate", id], root, env); };

describe("activate", () => {
  it("validates, switches the live site to the new release and records state", () => {
    const r = deploy("rel-0001", {});
    expect(r.status, r.stderr + r.stdout).toBe(0);
    expect(live()).toContain("Home rel-0001");
    expect(state("CURRENT")).toBe("rel-0001");
    expect(existsSync(path.join(root, "releases", "rel-0001.incoming"))).toBe(false);
  });

  it("a second release becomes current and the first becomes PREVIOUS", () => {
    deploy("rel-0001", {});
    const r = deploy("rel-0002", {});
    expect(r.status, r.stderr).toBe(0);
    expect(live()).toContain("rel-0002");
    expect([state("CURRENT"), state("PREVIOUS")]).toEqual(["rel-0002", "rel-0001"]);
  });

  it.each([
    ["a release without a sitemap", { "sitemap.xml": null }, /missing sitemap\.xml/],
    ["a sitemap with too few URLs", { "sitemap.xml": '<?xml version="1.0"?><urlset><url><loc>https://quickqare.in/</loc></url></urlset>' }, /only 1 URLs/],
    ["a home page that is not prerendered", { "index.html": '<html><div id="root"></div></html>' }, /not the prerendered page/],
    ["a home page without an <h1>", { "index.html": '<html><link rel="canonical" href="https://quickqare.in/"><div data-prerendered="true"></div></html>' }, /no <h1>/],
    ["a canonical on the wrong origin", { "index.html": '<html><link rel="canonical" href="https://www.quickqare.in/"><div data-prerendered="true"><h1>x</h1></div></html>' }, /canonical/],
    ["an indexable 404 shell", { "404.html": "<html>hello</html>" }, /404\.html must be noindex/],
    ["an indexable private shell", { "app-shell.html": "<html>hello</html>" }, /app-shell\.html must be noindex/],
    ["a manifest for another release", { ".release.json": JSON.stringify({ id: "someone-else" }) }, /does not belong/],
    ["a leaked .env file", { ".env": "SECRET=1" }, /forbidden file/],
    ["a leaked private key", { "keys/server.pem": "x" }, /forbidden file/],
    ["a script the home page needs but the upload lacks (half-copied)", { "assets/app-1.js": null }, /no assets|which is missing/],
  ])("REFUSES %s and leaves the live site untouched", (_n, over, re) => {
    expect(deploy("good-0001", {}).status).toBe(0);
    const before = live();
    const r = deploy("bad-0001", over);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(re);
    expect(live()).toBe(before);
    expect(state("CURRENT")).toBe("good-0001");
    expect(existsSync(path.join(root, "releases", "bad-0001"))).toBe(false);
  });

  it("refuses to overwrite an existing release id", () => {
    deploy("rel-0001", {});
    const r = deploy("rel-0001", {});
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/already exists/);
  });

  it.each(["../escape", "a/b", "short", "x y z abc", ""])("rejects the release id %j", (id) => {
    expect(bash(["prepare", id], root).status).not.toBe(0);
  });

  it("a legacy plain dist/ directory is only taken over with MIGRATE=1, and is kept as a release", () => {
    w(root, "dist/index.html", "LEGACY SITE");
    const refused = deploy("rel-0001", {});
    expect(refused.status).not.toBe(0);
    expect(refused.stderr).toMatch(/legacy layout/);
    expect(live()).toBe("LEGACY SITE");
    const done = deploy("rel-0001", {}, { MIGRATE: "1" });
    expect(done.status, done.stderr).toBe(0);
    expect(live()).toContain("rel-0001");
    expect(state("PREVIOUS")).toMatch(/^legacy-\d{14}$/);
    expect(readFileSync(path.join(root, "releases", state("PREVIOUS"), "index.html"), "utf8")).toBe("LEGACY SITE");
  });
});

describe("assets of earlier releases (tabs that were open during a deploy)", () => {
  const page = (id, js) => ({
    "index.html": `<!DOCTYPE html><html><head><link rel="canonical" href="https://quickqare.in/" /><script type="module" src="/assets/${js}"></script></head><body><div id="root" data-prerendered="true"><h1>Home ${id}</h1></div></body></html>`,
    "assets/app-1.js": null,
    [`assets/${js}`]: `// ${id}`,
  });
  const has = (f) => existsSync(path.join(root, "dist", f));

  it("keeps the previous release's chunks and images available after the switch", () => {
    deploy("rel-0001", { ...page("rel-0001", "app-aaa.js"), "assets/CartPage-aaa.js": "cart v1", "img/hero-aaa.webp": "v1" });
    const r = deploy("rel-0002", page("rel-0002", "app-bbb.js"));
    expect(r.status, r.stderr).toBe(0);
    expect(live("assets/CartPage-aaa.js")).toBe("cart v1");
    expect(live("assets/app-aaa.js")).toBe("// rel-0001");
    expect(live("img/hero-aaa.webp")).toBe("v1");
    expect(live()).toContain("app-bbb.js");
  });

  it("keeps them across several deploys while they are younger than the limit", () => {
    deploy("rel-0001", page("rel-0001", "app-aaa.js"));
    deploy("rel-0002", page("rel-0002", "app-bbb.js"));
    deploy("rel-0003", page("rel-0003", "app-ccc.js"));
    expect(has("assets/app-aaa.js") && has("assets/app-bbb.js") && has("assets/app-ccc.js")).toBe(true);
  });

  it("drops a file once it has been superseded for longer than ASSET_KEEP_DAYS", () => {
    deploy("rel-0001", page("rel-0001", "app-aaa.js"));
    deploy("rel-0002", page("rel-0002", "app-bbb.js"));
    const long = Math.floor(Date.now() / 1000) - 15 * 86400;
    writeFileSync(path.join(root, "releases", "rel-0002", ".carried-assets"), `${long} assets/app-aaa.js\n`);
    deploy("rel-0003", page("rel-0003", "app-ccc.js"));
    expect(has("assets/app-aaa.js")).toBe(false);
    expect(has("assets/app-bbb.js")).toBe(true);
  });

  it("never replaces a file that the new release ships itself, and copies nothing outside assets/ and img/", () => {
    deploy("rel-0001", { "assets/app-1.js": "old bytes", "old-page.html": "gone" });
    deploy("rel-0002", { "assets/app-1.js": "new bytes" });
    expect(live("assets/app-1.js")).toBe("new bytes");
    expect(has("old-page.html")).toBe(false);
  });

  it("after a rollback, tabs opened on the rolled-back release can still load their chunks and styles", () => {
    deploy("rel-0001", page("rel-0001", "app-aaa.js"));
    deploy("rel-0002", { ...page("rel-0002", "app-bbb.js"), "assets/CartPage-bbb.js": "cart v2", "assets/index-bbb.css": "v2" });
    const r = bash(["rollback"], root);
    expect(r.status, r.stderr).toBe(0);
    expect(live()).toContain("Home rel-0001");
    expect(live()).toContain("app-aaa.js");
    expect(live("assets/CartPage-bbb.js")).toBe("cart v2");
    expect(live("assets/index-bbb.css")).toBe("v2");
  });

  it("a half-copied upload is still refused (carried files cannot satisfy validation)", () => {
    deploy("rel-0001", {});
    const r = deploy("rel-0002", { "assets/app-1.js": null, "assets/other.js": "x" });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/which is missing/);
  });
});

describe("rollback", () => {
  it("returns to the previous release and swaps the state", () => {
    deploy("rel-0001", {});
    deploy("rel-0002", {});
    const r = bash(["rollback"], root);
    expect(r.status, r.stderr).toBe(0);
    expect(live()).toContain("rel-0001");
    expect([state("CURRENT"), state("PREVIOUS")]).toEqual(["rel-0001", "rel-0002"]);
  });
  it("can roll back to a named older release, and refuses nonsense", () => {
    deploy("rel-0001", {});
    deploy("rel-0002", {});
    deploy("rel-0003", {});
    expect(bash(["rollback", "rel-0001"], root).status).toBe(0);
    expect(live()).toContain("rel-0001");
    expect(bash(["rollback", "rel-0001"], root).status).not.toBe(0); // already active
    expect(bash(["rollback", "nope-0000"], root).status).not.toBe(0); // does not exist
  });
  it("fails cleanly when there is nothing to roll back to", () => {
    deploy("rel-0001", {});
    const r = bash(["rollback"], root);
    expect(r.status).not.toBe(0);
    expect(live()).toContain("rel-0001");
  });
});

describe("locking and pruning", () => {
  it("refuses to run while another deployment holds the lock", async () => {
    // A live process (a bash that reports its own pid and keeps running) stands in for the deployment holding the lock.
    const holder = spawn("bash", ["-c", "echo $$; sleep 20"], { stdio: ["ignore", "pipe", "ignore"] });
    const pid = await new Promise((res) => holder.stdout.once("data", (d) => res(String(d).trim())));
    try {
      w(root, ".deploy.lock/pid", pid);
      const r = bash(["prepare", "rel-0001"], root);
      expect(r.status).not.toBe(0);
      expect(r.stderr).toMatch(/another deployment/);
    } finally {
      holder.kill();
    }
  });
  it("takes over a stale lock (dead pid)", () => {
    w(root, ".deploy.lock/pid", "999999");
    expect(bash(["prepare", "rel-0001"], root).status).toBe(0);
  });
  it("keeps the newest KEEP_RELEASES but never deletes the current or previous release", () => {
    for (let i = 1; i <= 6; i++) { expect(deploy(`rel-000${i}`, {}, { KEEP_RELEASES: "3" }).status).toBe(0); }
    const left = readdirSync(path.join(root, "releases")).sort();
    expect(left).toContain("rel-0006");
    expect(left).toContain("rel-0005");
    expect(left.length).toBeLessThanOrEqual(3);
    expect(state("CURRENT")).toBe("rel-0006");
  });
  it("no deployment leaves its lock behind", () => {
    deploy("rel-0001", {});
    expect(existsSync(path.join(root, ".deploy.lock"))).toBe(false);
  });
});
