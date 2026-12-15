// Route-level indexation policy — the one table that decides, for every URL the app can serve:
//   * is it indexable (robots meta / X-Robots-Tag),
//   * is it in the sitemap,
//   * is it prerendered to static HTML at build time.
//
// Rules (see docs/phase-3a-technical-seo.md):
//   index   — public page with meaningful content.
//   noindex — reachable but not for search: private/transactional screens, utility forms, errors.
//             They are NEVER blocked in robots.txt, otherwise crawlers could not see the noindex.

import { canonicalPath } from "./site";

export type Indexation = "index" | "noindex";

export interface RoutePolicy {
  /** Stable id, also used for tests and docs. */
  id: string;
  /** Pattern: literal path, or with `:param` segments. */
  pattern: string;
  indexation: Indexation;
  /** Include in sitemap.xml (only ever true for `index` routes that return 200). */
  sitemap: boolean;
  /** Emit a static HTML file at build time. */
  prerender: boolean;
  /** Why — kept next to the rule so reviewers see the reasoning. */
  reason: string;
}

export const ROUTE_POLICIES: readonly RoutePolicy[] = [
  { id: "home", pattern: "/", indexation: "index", sitemap: true, prerender: true, reason: "Primary landing page." },
  { id: "beauty", pattern: "/beauty-for-women", indexation: "index", sitemap: true, prerender: true, reason: "Women's salon & beauty hub with real services and prices." },
  { id: "category", pattern: "/category/:slug", indexation: "index", sitemap: true, prerender: true, reason: "Service category pages; only slugs that exist in the catalog at build time are emitted." },
  { id: "terms", pattern: "/terms", indexation: "index", sitemap: true, prerender: true, reason: "Legal policy — must stay publicly reachable." },
  { id: "privacy", pattern: "/privacy-policy", indexation: "index", sitemap: true, prerender: true, reason: "Legal policy — must stay publicly reachable." },
  { id: "refund", pattern: "/refund-policy", indexation: "index", sitemap: true, prerender: true, reason: "Cancellation & refund policy — must stay publicly reachable." },
  { id: "anti-discrimination", pattern: "/anti-discrimination-policy", indexation: "index", sitemap: true, prerender: true, reason: "Public policy." },
  { id: "contact", pattern: "/contact-us", indexation: "index", sitemap: true, prerender: true, reason: "Public contact page." },
  { id: "register-professional", pattern: "/register-professional", indexation: "index", sitemap: true, prerender: true, reason: "Public recruitment page for service professionals (the form itself collects data only when submitted)." },
  { id: "delete-account", pattern: "/delete-account", indexation: "noindex", sitemap: false, prerender: true, reason: "Must stay publicly reachable (app-store requirement) but is a utility page, not search content." },
  // ── Private / transactional: never indexed, never in the sitemap ──
  { id: "cart", pattern: "/cart", indexation: "noindex", sitemap: false, prerender: false, reason: "Customer cart." },
  { id: "bookings", pattern: "/bookings", indexation: "noindex", sitemap: false, prerender: false, reason: "Customer bookings list." },
  { id: "booking", pattern: "/bookings/:id", indexation: "noindex", sitemap: false, prerender: false, reason: "Booking detail, payment and partner info." },
  { id: "profile", pattern: "/profile", indexation: "noindex", sitemap: false, prerender: false, reason: "Customer profile." },
  { id: "complaints", pattern: "/complaints", indexation: "noindex", sitemap: false, prerender: false, reason: "Customer complaints." },
  { id: "complaints-new", pattern: "/complaints/new", indexation: "noindex", sitemap: false, prerender: false, reason: "Customer complaints." },
  { id: "referral", pattern: "/referral", indexation: "noindex", sitemap: false, prerender: false, reason: "Login-walled referral page (was indexed — audit QQ-006)." },
];

/** Path prefixes of private areas, used by nginx (X-Robots-Tag), the app shell and tests. */
export const PRIVATE_PREFIXES = ["/cart", "/bookings", "/profile", "/complaints", "/referral"] as const;

export function matchPattern(pattern: string, path: string): Record<string, string> | null {
  const a = pattern.split("/").filter(Boolean);
  const b = canonicalPath(path).split("/").filter(Boolean);
  if (a.length !== b.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(":")) {
      try {
        params[a[i].slice(1)] = decodeURIComponent(b[i]);
      } catch {
        return null;
      }
    } else if (a[i] !== b[i]) return null;
  }
  return params;
}

export function resolveRoute(path: string): { policy: RoutePolicy; params: Record<string, string> } | null {
  for (const policy of ROUTE_POLICIES) {
    const params = matchPattern(policy.pattern, path);
    if (params) return { policy, params };
  }
  return null;
}

/** Unknown paths are 404s (and noindex): no soft 404. */
export function isKnownRoute(path: string): boolean {
  return resolveRoute(path) !== null;
}

export function isPrivatePath(path: string): boolean {
  const p = canonicalPath(path);
  return PRIVATE_PREFIXES.some((x) => p === x || p.startsWith(x + "/"));
}
