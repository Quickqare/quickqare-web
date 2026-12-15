// Composes a final HTML document from the Vite-built template, the rendered React markup and the page's metadata.

import { EMBED_ID, serializeEmbedded, type EmbeddedData } from "../data/publicData";
import { HTML_LANG } from "../seo/site";

export const HEAD_MARKER = "<!--qq-seo-head-->";

export interface ComposeInput {
  template: string;
  headTags: string;
  /** Rendered React markup; null for client-only shells (private routes, 404). */
  appHtml: string | null;
  data?: EmbeddedData;
  /** Extra <head> lines (modulepreload / LCP preload). */
  preloads?: string[];
  /** Text shown without JavaScript in client-only shells. */
  noscript?: string;
}

export function composeHtml(i: ComposeInput): string {
  let html = i.template;
  if (!html.includes(HEAD_MARKER)) throw new Error("template is missing the SEO head marker");
  html = html.replace(HEAD_MARKER, () => [i.headTags, ...(i.preloads ?? [])].filter(Boolean).join("\n    "));
  html = html.replace(/<html lang="[^"]*"/, `<html lang="${HTML_LANG}"`);
  const rootRe = /<div id="root"><\/div>/;
  if (!rootRe.test(html)) throw new Error("template is missing the empty #root element");
  if (i.appHtml !== null) {
    const data = i.data ? `<script type="application/json" id="${EMBED_ID}">${serializeEmbedded(i.data)}</script>` : "";
    html = html.replace(rootRe, () => `<div id="root" data-prerendered="true">${i.appHtml}</div>${data}`);
  } else {
    const ns = i.noscript ? `<noscript>${i.noscript}</noscript>` : "";
    html = html.replace(rootRe, () => `<div id="root"></div>${ns}`);
  }
  return html;
}
