// Build-time prerender entry (bundled by `vite build --ssr`, run by scripts/prerender.mjs).
// Not used in the browser.
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router-dom/server";
import Root from "./Root";
import { preloadRoute } from "./App";
import { HeadCollectorProvider, type HeadCollector } from "./seo/Seo";
import { __resetCatalogForTests, seedCatalog } from "./lib/catalog";
import { __resetPolicyForTests, seedPolicy, setSnapshotTime, type EmbeddedData } from "./data/publicData";
import { seedAppConfig } from "./hooks/useAppConfig";

export { planSite, sitemapEntries, sitemapXml, fileForPath } from "./prerender/plan";
export type { Snapshot, PlannedPage } from "./prerender/plan";
export { composeHtml } from "./prerender/html";
export { buildHeadTags, renderHeadTags, validateMeta } from "./seo/meta";
export { metaForPath } from "./seo/pages";
export { resolveRoute, ROUTE_POLICIES } from "./seo/routes";
export { groupIntoCategories } from "./lib/catalog";
export { SITE_ORIGIN, canonicalPath } from "./seo/site";
export { projectService } from "./lib/publicCatalog";
export { validateRedirects, renderNginxMaps } from "./seo/redirects";
export { validateSnapshot } from "./prerender/validate";
export type { PreviousRelease } from "./prerender/validate";

/** Renders one URL with its page data. Sequential use only (the stores are module-level, like in the browser). */
export async function renderPage(url: string, data: EmbeddedData): Promise<{ html: string; meta: import("./seo/meta").PageMeta | null; lcp?: HeadCollector["lcp"] }> {
  await preloadRoute(url);
  __resetCatalogForTests();
  __resetPolicyForTests();
  if (data.services) seedCatalog(data.services, data.scope ?? "all");
  if (data.appConfig) seedAppConfig(data.appConfig);
  if (data.policy) seedPolicy(data.policy.type, data.policy.value);
  setSnapshotTime(data.generatedAt);
  const collector: HeadCollector = { meta: null };
  const html = renderToString(
    <HeadCollectorProvider collector={collector}>
      <StaticRouter location={url}>
        <Root />
      </StaticRouter>
    </HeadCollectorProvider>,
  );
  return { html, meta: collector.meta, lcp: collector.lcp };
}
