import { createContext, useContext, useEffect, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { useServices } from "../lib/catalog";
import { SEO_ATTR, buildHeadTags, type HeadTag, type PageMeta } from "./meta";
import { metaForPath, notFoundMeta } from "./pages";
import { resolveRoute } from "./routes";

// Server render: the prerender hands the page a collector; <Seo> writes the page's metadata into it
// while rendering, and the prerender serialises it into <head>. Browser: <Seo> applies the same tags
// after every navigation, replacing only the tags it owns (data-qq-seo).

export interface HeadCollector {
  meta: PageMeta | null;
  /** The first priority (LCP) image rendered, so the prerender can <link rel=preload> it. */
  lcp?: { href: string; srcSet?: string; sizes?: string };
}
const CollectorContext = createContext<HeadCollector | null>(null);
export function useHeadCollector(): HeadCollector | null {
  return useContext(CollectorContext);
}
export function HeadCollectorProvider({ collector, children }: { collector: HeadCollector; children: ReactNode }) {
  return <CollectorContext.Provider value={collector}>{children}</CollectorContext.Provider>;
}

/** Applies tags to document.head (browser only). Exported for tests. */
export function applyHeadTags(tags: HeadTag[], doc: Document = document): void {
  const head = doc.head;
  head.querySelectorAll(`[${SEO_ATTR}]`).forEach((el) => el.remove());
  // Anything an older shell left behind that would duplicate our tags.
  head.querySelectorAll('meta[name="description"]:not([data-qq-seo]), link[rel="canonical"]:not([data-qq-seo]), meta[name="robots"]:not([data-qq-seo])').forEach((el) => el.remove());
  for (const t of tags) {
    if (t.tag === "title") {
      doc.title = t.text ?? "";
      const el = doc.querySelector("title") ?? head.appendChild(doc.createElement("title"));
      el.setAttribute(SEO_ATTR, "");
      continue;
    }
    const el = doc.createElement(t.tag);
    for (const [k, v] of Object.entries(t.attrs)) el.setAttribute(k, v);
    el.setAttribute(SEO_ATTR, "");
    if (t.text) el.textContent = t.text;
    head.appendChild(el);
  }
}

export function Seo(meta: PageMeta) {
  const collector = useContext(CollectorContext);
  if (collector) collector.meta = meta; // server render only; no provider in the browser
  const key = JSON.stringify(meta);
  useEffect(() => {
    applyHeadTags(buildHeadTags(meta));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return null;
}

function CategoryRouteSeo({ pathname, slug }: { pathname: string; slug: string }) {
  // Only category pages need the catalog for their metadata (the category's real service names).
  const { categories, loading } = useServices([slug]);
  const meta = metaForPath(pathname, { categories: loading ? null : categories });
  // Catalog loaded and no such public category: this URL is not a page (the server answers 404 for it).
  const missing = !loading && !meta.indexable;
  return <Seo {...(missing ? notFoundMeta(pathname) : meta)} />;
}

/** One place that sets the metadata for whatever route is showing. */
export function RouteSeo() {
  const { pathname } = useLocation();
  const hit = resolveRoute(pathname);
  if (hit?.policy.id === "category") return <CategoryRouteSeo pathname={pathname} slug={hit.params.slug} />;
  return <Seo {...metaForPath(pathname, { categories: null })} />;
}
