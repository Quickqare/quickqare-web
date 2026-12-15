import { describe, expect, it } from "vitest";
// @ts-expect-error plain JS module shared with the build script (no types needed)
import { imageHash as nodeHash } from "../../scripts/lib/hash.mjs";
import { imageHash, variantFor } from "./imageVariants";
import { __resetCatalogForTests, seedCatalog, useServices, type Service } from "./catalog";
import { renderHook } from "@testing-library/react";

describe("image variants", () => {
  it("the browser hash equals the build script's hash", () => {
    for (const u of ["https://pub-x.r2.dev/services/1.jpg", "https://res.cloudinary.com/a/image/upload/v1/x.jpg", "", "é/ü?x=1"]) {
      expect(imageHash(u)).toBe(nodeHash(u));
    }
  });

  it("builds a srcset of same-origin, content-versioned WebP files and the intrinsic size", () => {
    const url = "https://pub-x.r2.dev/services/1.jpg";
    const table = { [imageHash(url)]: { o: [1600, 1200] as [number, number], w: [400, 800], v: "abc12345" } };
    const v = variantFor(url, table)!;
    expect(v.srcSet).toBe(`/img/${imageHash(url)}-400.abc12345.webp 400w, /img/${imageHash(url)}-800.abc12345.webp 800w`);
    expect(v.src).toBe(`/img/${imageHash(url)}-800.abc12345.webp`);
    expect([v.width, v.height]).toEqual([800, 600]);
  });

  it("falls back to the original (null) for unknown, empty or blank URLs", () => {
    expect(variantFor("https://nope/x.jpg", {})).toBeNull();
    expect(variantFor("", {})).toBeNull();
    expect(variantFor(undefined, {})).toBeNull();
  });
});

describe("catalog store: build-time snapshot first, live data replaces it", () => {
  const svc = (id: string, slug: string) => ({ _id: id, name: id, price: 1, category: { _id: slug, name: slug, slug } }) as Service;

  it("a page snapshot satisfies only the categories it covers", () => {
    __resetCatalogForTests();
    seedCatalog([svc("a", "ac")], ["ac"]);
    expect(renderHook(() => useServices(["ac"])).result.current.loading).toBe(false);
    expect(renderHook(() => useServices(["ac"])).result.current.categories.map((c) => c.slug)).toEqual(["ac"]);
    expect(renderHook(() => useServices(["mehendi"])).result.current.loading).toBe(true);
    expect(renderHook(() => useServices()).result.current.loading).toBe(true); // needs the full catalog
    __resetCatalogForTests();
  });

  it("an 'all' snapshot satisfies every consumer; nothing seeded means loading", () => {
    __resetCatalogForTests();
    expect(renderHook(() => useServices()).result.current.loading).toBe(true);
    seedCatalog([svc("a", "ac"), svc("m", "mehendi")], "all");
    expect(renderHook(() => useServices()).result.current.loading).toBe(false);
    expect(renderHook(() => useServices(["whatever"])).result.current.loading).toBe(false);
    __resetCatalogForTests();
  });
});
