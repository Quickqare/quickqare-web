// Which catalog categories are public, indexable pages. Shared by the home page (category tiles),
// the category page and the build-time prerender, so a category is either everywhere or nowhere.
import { catName, catSlug, toUrlSlug, type GroupedCategory, type Service } from "./catalog";

const BEAUTY_NAMES = new Set(["salon for women", "hair studio for women", "makeup saree styling", "makeup, saree & styling"]);

/** Beauty is one bundled page (/beauty-for-women); its catalog categories are not standalone pages. */
export const isBeautyCategoryName = (name: string): boolean => BEAUTY_NAMES.has(name.toLowerCase());

/** Celebration/cake categories are switched off (cakes were discontinued) and are never public pages. */
export const isCelebrationCategoryLike = (c: { name: string; slug?: string }): boolean =>
  /celebration|cake|bakery|bake/.test(`${c.name} ${c.slug ?? ""}`.toLowerCase());

/** True when a grouped category should be a standalone, indexable /category/<slug> page. */
export function isPublicCategory(c: GroupedCategory): boolean {
  if (!c.name || !c.slug) return false;
  if (isBeautyCategoryName(c.name) || isCelebrationCategoryLike(c)) return false;
  return c.services.some((s) => s.isActive !== false); // nothing bookable yet → "coming soon", not a page
}

export function publicCategories(categories: GroupedCategory[]): GroupedCategory[] {
  return categories.filter(isPublicCategory);
}

export function beautyCategories(categories: GroupedCategory[]): GroupedCategory[] {
  return categories.filter((c) => isBeautyCategoryName(c.name));
}

/** Latest updatedAt among a category's services — a real "last modified", or undefined if none is known. */
export function lastModified(services: Service[]): string | undefined {
  let best = 0;
  for (const s of services) {
    const t = Date.parse(s.updatedAt ?? "");
    if (Number.isFinite(t) && t > best) best = t;
  }
  return best ? new Date(best).toISOString() : undefined;
}

export { catName, catSlug, toUrlSlug };

/** Fields the home page and cart need from a service; everything else (galleries, ingredients, cake options) is dropped. */
export function projectService(s: Service): Service {
  const cat = typeof s.category === "object" && s.category ? { _id: s.category._id, name: s.category.name, slug: s.category.slug, imageUrl: s.category.imageUrl, webImageUrl: s.category.webImageUrl } : s.category;
  const out: Record<string, unknown> = {
    _id: s._id, name: s.name, price: s.price, description: s.description, imageUrl: s.imageUrl, webImageUrl: s.webImageUrl,
    category: cat, subCategory: s.subCategory, duration: s.duration, isActive: s.isActive, isHighlighted: s.isHighlighted,
    highlightOrder: s.highlightOrder, minLeadDays: s.minLeadDays, cancellationPolicyType: s.cancellationPolicyType,
    cancellationTiers: s.cancellationTiers, sinceBookingTiers: s.sinceBookingTiers, cancellationGrace: s.cancellationGrace,
    updatedAt: s.updatedAt,
  };
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out as unknown as Service;
}

const SERVICE_PUBLIC_FIELDS = [
  "_id", "name", "price", "description", "imageUrl", "webImageUrl", "subCategory", "duration", "isActive", "isHighlighted",
  "highlightOrder", "minLeadDays", "cancellationPolicyType", "cancellationTiers", "sinceBookingTiers", "cancellationGrace",
  "webMedia360", "webAutoSlideEnabled", "webAutoSlideSeconds", "faceWaxingAreaImages", "updatedAt",
] as const;

/**
 * Allow-list of what may be written into public HTML for a service on category/beauty pages: exactly what those pages
 * render or the cart needs. Anything else the API returns (commission, pricing rules, learned durations, skill tiers,
 * popularity scores, platform-fee overrides …) is internal and never leaves the build. A new API field is therefore
 * private by default.
 */
export function publicService(s: Service): Service {
  const cat = typeof s.category === "object" && s.category
    ? { _id: s.category._id, name: s.category.name, slug: s.category.slug, imageUrl: s.category.imageUrl, webImageUrl: s.category.webImageUrl }
    : s.category;
  const out: Record<string, unknown> = { category: cat };
  const src = s as unknown as Record<string, unknown>;
  for (const k of SERVICE_PUBLIC_FIELDS) if (src[k] !== undefined) out[k] = src[k];
  return out as unknown as Service;
}
