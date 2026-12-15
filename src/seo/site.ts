// Single source of truth for site-wide SEO constants. Imported by the app (browser),
// the build-time prerender and the sitemap generator, so none of them can disagree.

/** Preferred canonical origin. Changing it requires the redirect rules in deploy/ to change too. */
export const SITE_ORIGIN = "https://quickqare.in";
export const SITE_NAME = "QuickQare";
export const LEGAL_NAME = "QAREHUB TECHNOLOGIES PRIVATE LIMITED";
export const DEFAULT_LOCALE = "en_IN";
export const HTML_LANG = "en-IN";
export const OG_IMAGE_PATH = "/og/quickqare-og.jpg";
export const OG_IMAGE_WIDTH = 1200;
export const OG_IMAGE_HEIGHT = 630;

/** Query parameters that only carry campaign attribution. They are kept in the address bar (so
 *  attribution survives) but never appear in canonical URLs or the sitemap. */
export const TRACKING_PARAMS = [
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "utm_id",
  "gclid", "gbraid", "wbraid", "fbclid", "msclkid", "ttclid", "yclid", "mc_cid", "mc_eid", "_ga", "_gl",
] as const;

/**
 * Canonical path for any pathname: lower-case, no trailing slash (except "/"), no duplicate slashes,
 * no query string or fragment. Pure and deterministic so nginx rules, the sitemap and <link rel=canonical> agree.
 */
export function canonicalPath(pathname: string): string {
  let p = String(pathname || "/").split(/[?#]/)[0];
  try {
    p = decodeURIComponent(p);
  } catch {
    /* keep raw */
  }
  p = p.toLowerCase().replace(/\/{2,}/g, "/");
  if (!p.startsWith("/")) p = "/" + p;
  if (p.length > 1) p = p.replace(/\/+$/, "");
  // Encode anything outside the unreserved set, keeping "/" separators.
  return p.split("/").map((s) => encodeURIComponent(s)).join("/") || "/";
}

export function canonicalUrl(pathname: string): string {
  return SITE_ORIGIN + canonicalPath(pathname);
}

export function absoluteUrl(pathOrUrl: string): string {
  return /^https?:\/\//i.test(pathOrUrl) ? pathOrUrl : SITE_ORIGIN + (pathOrUrl.startsWith("/") ? pathOrUrl : "/" + pathOrUrl);
}
