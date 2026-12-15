import { describe, expect, it } from "vitest";
import { isKnownRoute } from "./routes";
import { canonicalPath } from "./site";

// Source-level broken-link check: every internal link or navigation written as a literal path in the app
// must be a route the site actually has (so a typo or a removed page cannot ship a dead link).
const files = import.meta.glob("../**/*.tsx", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

function literalPaths(src: string): string[] {
  const out: string[] = [];
  const patterns = [
    /\bto="(\/[^"{}$]*)"/g,                 // <Link to="/x">
    /\bhref="(\/[^"{}$]*)"/g,               // <a href="/x">
    /\bnavigate\("(\/[^"{}$]*)"/g,          // navigate("/x")
    /\bto=\{`(\/[^`$]*)`\}/g,               // <Link to={`/x`}> without interpolation
  ];
  for (const re of patterns) for (const m of src.matchAll(re)) out.push(m[1]);
  return out;
}

describe("internal links written in the source", () => {
  const found: { file: string; path: string }[] = [];
  for (const [file, src] of Object.entries(files)) {
    if (/\.test\.tsx?$/.test(file)) continue;
    for (const p of literalPaths(src)) found.push({ file, path: p });
  }

  it("finds the links (guards against the regexes silently matching nothing)", () => {
    expect(found.length).toBeGreaterThan(20);
  });

  it("every literal internal link resolves to an existing route", () => {
    const broken = found.filter(({ path }) => {
      const p = canonicalPath(path.split("?")[0]);
      return !isKnownRoute(p) && !/^\/(img|assets|og)\//.test(p) && p !== "/favicon.svg";
    });
    expect(broken, JSON.stringify(broken)).toEqual([]);
  });

  it("dynamic category links (to={`/category/${…}`}) target the /category/:slug route", () => {
    const dyn = Object.entries(files).flatMap(([, src]) => [...src.matchAll(/to=\{`(\/[a-z-]+\/)\$\{/g)].map((m) => m[1]));
    for (const prefix of new Set(dyn)) expect(isKnownRoute(prefix + "x"), prefix).toBe(true);
  });
});
