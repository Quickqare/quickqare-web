// Which pictures have an optimised, self-hosted WebP copy (produced at build time by scripts/optimize-images.mjs).
// If the manifest is missing or a picture is not in it, callers simply use the original URL.

export interface ImageVariant {
  src: string;
  srcSet: string;
  /** Intrinsic size of the LARGEST variant, for width/height attributes (prevents layout shift). */
  width: number;
  height: number;
}

type Manifest = Record<string, { o: [number, number]; w: number[]; v: string }>;

// import.meta.glob tolerates the file not existing (offline first build) — the manifest is then empty.
const modules = import.meta.glob("../generated/image-manifest.json", { eager: true, import: "default" }) as Record<string, Manifest>;
const manifest: Manifest = Object.values(modules)[0] ?? {};

/** FNV-1a 32-bit, base 36. Identical to scripts/lib/hash.mjs (tested). */
export function imageHash(url: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < url.length; i++) {
    h ^= url.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36).padStart(7, "0");
}

export function variantFor(url: string | undefined | null, table: Manifest = manifest): ImageVariant | null {
  if (!url) return null;
  const key = imageHash(url.trim());
  const entry = table[key];
  if (!entry || entry.w.length === 0) return null;
  const widths = entry.w;
  const biggest = widths[widths.length - 1];
  const [ow, oh] = entry.o;
  return {
    src: `/img/${key}-${biggest}.${entry.v}.webp`,
    srcSet: widths.map((w) => `/img/${key}-${w}.${entry.v}.webp ${w}w`).join(", "),
    width: biggest,
    height: Math.round((biggest * oh) / ow),
  };
}
