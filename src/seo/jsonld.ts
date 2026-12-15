// Typed builders for structured data. Only facts that are true and visible on the site are emitted:
// no ratings, reviews, prices-as-offers or opening hours until those are real and verified.

import { LEGAL_NAME, SITE_NAME, SITE_ORIGIN, canonicalUrl } from "./site";

export interface Crumb {
  name: string;
  /** Path of the crumb; the last crumb is the current page. */
  path: string;
}

export function breadcrumbList(crumbs: readonly Crumb[]): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: canonicalUrl(c.path),
    })),
  };
}

export function organization(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE_NAME,
    legalName: LEGAL_NAME,
    url: SITE_ORIGIN + "/",
  };
}

export function webSite(): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    url: SITE_ORIGIN + "/",
    inLanguage: "en-IN",
  };
}
