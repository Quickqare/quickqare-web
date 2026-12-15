// Type-safe page metadata and the pure functions that turn it into <head> tags.
// Used by the browser (Seo component) and by the build-time prerender, so a page's tags are
// identical whether they were written into the static HTML or applied after navigation.

import {
  DEFAULT_LOCALE, OG_IMAGE_HEIGHT, OG_IMAGE_PATH, OG_IMAGE_WIDTH, SITE_NAME, absoluteUrl, canonicalUrl,
} from "./site";

export interface PageMeta {
  /** Unique, human title WITHOUT the brand suffix (added once here). */
  title: string;
  /** Unique description, 70–160 characters of real page content. */
  description: string;
  /** Pathname used to derive the canonical URL (query/hash/case/trailing slash are ignored). */
  path: string;
  indexable: boolean;
  /** Absolute or site-relative social image; defaults to the brand card. */
  image?: { url: string; width?: number; height?: number; alt?: string };
  ogType?: "website" | "article";
  /** Overrides the default robots value for non-indexable pages (private screens use "noindex, nofollow"). */
  robots?: string;
  /** Pages that are not a real URL of the site (404) get no canonical link. */
  noCanonical?: boolean;
  /** JSON-LD objects to embed. */
  jsonLd?: ReadonlyArray<Record<string, unknown>>;
}

export const TITLE_MAX = 65;
export const DESCRIPTION_MIN = 50;
export const DESCRIPTION_MAX = 165;

export function fullTitle(title: string): string {
  return /quickqare/i.test(title) ? title : `${title} | ${SITE_NAME}`;
}

export interface HeadTag {
  tag: "title" | "meta" | "link" | "script";
  attrs: Record<string, string>;
  /** Text content (title, json-ld). */
  text?: string;
}

/** Marks tags this system owns so they can be replaced on SPA navigation without touching anything else. */
export const SEO_ATTR = "data-qq-seo";

export function buildHeadTags(m: PageMeta): HeadTag[] {
  const url = canonicalUrl(m.path);
  const title = fullTitle(m.title);
  const img = m.image ?? { url: OG_IMAGE_PATH, width: OG_IMAGE_WIDTH, height: OG_IMAGE_HEIGHT, alt: `${SITE_NAME} — home services in Kolkata` };
  const imgUrl = absoluteUrl(img.url);
  const robots = m.indexable ? "index, follow, max-image-preview:large" : (m.robots ?? "noindex, follow");

  const tags: HeadTag[] = [
    { tag: "title", attrs: {}, text: title },
    { tag: "meta", attrs: { name: "description", content: m.description } },
    { tag: "meta", attrs: { name: "robots", content: robots } },
    { tag: "meta", attrs: { property: "og:site_name", content: SITE_NAME } },
    { tag: "meta", attrs: { property: "og:locale", content: DEFAULT_LOCALE } },
    { tag: "meta", attrs: { property: "og:type", content: m.ogType ?? "website" } },
    { tag: "meta", attrs: { property: "og:title", content: title } },
    { tag: "meta", attrs: { property: "og:description", content: m.description } },
    { tag: "meta", attrs: { property: "og:image", content: imgUrl } },
  ];
  if (img.width) tags.push({ tag: "meta", attrs: { property: "og:image:width", content: String(img.width) } });
  if (img.height) tags.push({ tag: "meta", attrs: { property: "og:image:height", content: String(img.height) } });
  if (img.alt) tags.push({ tag: "meta", attrs: { property: "og:image:alt", content: img.alt } });
  if (!m.noCanonical) {
    tags.splice(4, 0, { tag: "link", attrs: { rel: "canonical", href: url } });
    tags.splice(9, 0, { tag: "meta", attrs: { property: "og:url", content: url } });
  }
  tags.push(
    { tag: "meta", attrs: { name: "twitter:card", content: "summary_large_image" } },
    { tag: "meta", attrs: { name: "twitter:title", content: title } },
    { tag: "meta", attrs: { name: "twitter:description", content: m.description } },
    { tag: "meta", attrs: { name: "twitter:image", content: imgUrl } },
  );
  if (img.alt) tags.push({ tag: "meta", attrs: { name: "twitter:image:alt", content: img.alt } });
  for (const ld of m.jsonLd ?? []) {
    tags.push({ tag: "script", attrs: { type: "application/ld+json" }, text: jsonLdString(ld) });
  }
  return tags;
}

/** JSON for embedding in HTML: "<" is escaped so a value can never close the script element. */
export function jsonLdString(obj: unknown): string {
  return JSON.stringify(obj)
    .replace(/</g, String.fromCharCode(92) + "u003c")
    .split(String.fromCharCode(0x2028)).join(String.fromCharCode(92) + "u2028")
    .split(String.fromCharCode(0x2029)).join(String.fromCharCode(92) + "u2029");
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Serialises tags for the static HTML (build-time prerender). */
export function renderHeadTags(tags: HeadTag[]): string {
  return tags
    .map((t) => {
      const attrs = Object.entries({ ...t.attrs, [SEO_ATTR]: "" })
        .map(([k, v]) => (v === "" ? k : `${k}="${escapeHtml(v)}"`))
        .join(" ");
      if (t.tag === "title") return `<title ${SEO_ATTR}>${escapeHtml(t.text ?? "")}</title>`;
      if (t.tag === "script") return `<script ${attrs}>${t.text ?? ""}</script>`;
      return `<${t.tag} ${attrs} />`;
    })
    .join("\n    ");
}

/** Problems with a page's metadata (empty array = fine). Used by tests and the build verifier. */
export function validateMeta(m: PageMeta): string[] {
  const out: string[] = [];
  const t = fullTitle(m.title);
  if (!m.title.trim()) out.push("empty title");
  if (t.length > TITLE_MAX) out.push(`title longer than ${TITLE_MAX} (${t.length})`);
  if (m.description.length < DESCRIPTION_MIN) out.push(`description shorter than ${DESCRIPTION_MIN}`);
  if (m.description.length > DESCRIPTION_MAX) out.push(`description longer than ${DESCRIPTION_MAX} (${m.description.length})`);
  if (!m.path.startsWith("/")) out.push("path must start with /");
  if (/[?#]/.test(m.path)) out.push("path must not contain query or fragment");
  return out;
}
