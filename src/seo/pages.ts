// Metadata for every route — ONE pure function used by the browser (<RouteSeo/>) and by the
// build-time prerender, so the static HTML and the client always agree and tests can check them all.
//
// Content rules: only facts that are true and already visible on the site. No ratings, review counts,
// "best/No.1" claims, response-time promises or prices (prices change; they are not repeated in metadata).

import type { GroupedCategory } from "../lib/catalog";
import { isVariantService, toUrlSlug } from "../lib/catalog";
import { isPublicCategory } from "../lib/publicCatalog";
import { breadcrumbList, organization, webSite, type Crumb } from "./jsonld";
import type { PageMeta } from "./meta";
import { resolveRoute } from "./routes";
import { canonicalPath } from "./site";

export interface MetaContext {
  /** Grouped catalog if it is known (build snapshot or live); null when not loaded yet. */
  categories: GroupedCategory[] | null;
}

const HOME: Crumb = { name: "QuickQare", path: "/" };

export const POLICY_PAGES = {
  "/terms": { type: "terms", name: "Terms & Conditions", title: "Terms & Conditions", description: "The rules and guidelines for using the QuickQare platform to book home services." },
  "/privacy-policy": { type: "privacy", name: "Privacy Policy", title: "Privacy Policy", description: "How QuickQare collects, uses and protects your personal data when you book home services." },
  "/refund-policy": { type: "refund", name: "Cancellation & Refund Policy", title: "Cancellation & Refund Policy", description: "When you can cancel a QuickQare booking and the conditions under which refunds are processed." },
  "/anti-discrimination-policy": { type: "anti_discrimination", name: "Anti-discrimination Policy", title: "Anti-discrimination Policy", description: "QuickQare's commitment to a platform free of discrimination for customers and service professionals." },
} as const;
export type PolicyPath = keyof typeof POLICY_PAGES;

const titleCase = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), 20)).replace(/[,;:\s]+$/, "") + "…";
}

function nameFromSlug(slug: string): string {
  return titleCase(slug.replace(/-/g, " "));
}

export function categoryMeta(slug: string, cat: GroupedCategory | null): PageMeta {
  const path = "/category/" + slug;
  const name = cat ? titleCase(cat.name.trim()) : nameFromSlug(slug);
  const services = cat
    ? cat.services.filter((s) => s.isActive !== false && !isVariantService(s)).map((s) => s.name.trim()).filter(Boolean)
    : [];
  const list = services.slice(0, 3).join(", ");
  const description = list
    ? clip(`Book ${list} and more at home in Kolkata with QuickQare. See what each service includes and book online.`, 160)
    : clip(`Book ${name} services at home in Kolkata with QuickQare. See what each service includes and book online.`, 160);
  const crumbs: Crumb[] = [HOME, { name, path }];
  return {
    title: clip(`${name} services at home in Kolkata`, 54),
    description,
    path,
    indexable: !!cat && isPublicCategory(cat),
    jsonLd: [breadcrumbList(crumbs)],
  };
}

export function notFoundMeta(_path?: string): PageMeta {
  return {
    title: "Page not found",
    description: "The page you are looking for does not exist or has moved. Go back to the QuickQare home page to browse services.",
    path: "/404", // never echo the requested URL (it can contain anything a visitor or attacker typed)
    indexable: false,
    noCanonical: true,
  };
}

export function metaForPath(rawPath: string, ctx: MetaContext): PageMeta {
  const path = canonicalPath(rawPath);
  const hit = resolveRoute(path);
  if (!hit) return notFoundMeta(path);
  const { policy, params } = hit;

  switch (policy.id) {
    case "home":
      return {
        title: "QuickQare — Home services in Kolkata",
        description: "Book AC services, beauty and salon at home, hair treatments, makeup and mehendi in Kolkata. See prices up front and pay securely online.",
        path: "/",
        indexable: true,
        jsonLd: [organization(), webSite()],
      };
    case "beauty":
      return {
        title: "Salon & beauty services at home for women in Kolkata",
        description: "Book salon, hair, makeup, saree and styling services for women at home in Kolkata with QuickQare. See services and prices, then book online.",
        path,
        indexable: true,
        jsonLd: [breadcrumbList([HOME, { name: "Beauty for women", path }])],
      };
    case "category": {
      const slug = params.slug;
      const cat = ctx.categories?.find((c) => toUrlSlug(c) === slug) ?? null;
      return categoryMeta(slug, cat);
    }
    case "terms":
    case "privacy":
    case "refund":
    case "anti-discrimination": {
      const p = POLICY_PAGES[path as PolicyPath];
      return {
        title: p.title,
        description: p.description,
        path,
        indexable: true,
        jsonLd: [breadcrumbList([HOME, { name: p.name, path }])],
      };
    }
    case "contact":
      return {
        title: "Contact QuickQare",
        description: "Contact the QuickQare support team about a booking, a service or a complaint. Email and phone details are listed on this page.",
        path,
        indexable: true,
        jsonLd: [breadcrumbList([HOME, { name: "Contact us", path }])],
      };
    case "register-professional":
      return {
        title: "Join QuickQare as a service professional",
        description: "Are you a technician, beautician or mehendi artist in Kolkata? Request a callback to join QuickQare as a service professional.",
        path,
        indexable: true,
        jsonLd: [breadcrumbList([HOME, { name: "Register as a professional", path }])],
      };
    case "delete-account":
      return {
        title: "Delete your QuickQare account",
        description: "How to request deletion of your QuickQare account and personal data, and what happens to your bookings and records.",
        path,
        indexable: false,
      };
    default:
      // Private / transactional screens.
      return {
        title: privateTitle(policy.id),
        description: "Private QuickQare customer page. Log in to view your cart, bookings and account details.",
        // The route pattern, not the URL: a booking id must never reach the page's metadata.
        path: policy.pattern.replace(/:\w+/g, "id"),
        indexable: false,
        robots: "noindex, nofollow",
        noCanonical: true,
      };
  }
}

function privateTitle(id: string): string {
  switch (id) {
    case "cart": return "Your cart";
    case "bookings": return "Your bookings";
    case "booking": return "Booking details";
    case "profile": return "Your profile";
    case "complaints":
    case "complaints-new": return "Complaints";
    case "referral": return "Refer & earn";
    default: return "Your account";
  }
}

/** Breadcrumb trail shown on the page (and mirrored in JSON-LD). Empty on the home page. */
export function breadcrumbsFor(rawPath: string, ctx: MetaContext): Crumb[] {
  const m = metaForPath(rawPath, ctx);
  const ld = m.jsonLd?.find((x) => x["@type"] === "BreadcrumbList") as { itemListElement?: { name: string; item: string }[] } | undefined;
  if (!ld?.itemListElement) return [];
  return ld.itemListElement.map((e) => ({ name: e.name, path: new URL(e.item).pathname }));
}
