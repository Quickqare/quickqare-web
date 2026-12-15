import { useEffect, useMemo, useSyncExternalStore } from "react";
import client from "../api/client";
import { getSavedLocation, onLocationChanged } from "./location";

// ─── Types ────────────────────────────────────────────────────────────────────
export type CategoryObj = { _id: string; name: string; slug?: string; imageUrl?: string; webImageUrl?: string };

export type CakeWeight = { label: string; priceDelta: number };
export type CakeFlavour = { name: string; priceDelta: number };
export type CakeAddon = { name: string; price: number };
export type ServiceCustomization = {
  weights: CakeWeight[];
  flavours: CakeFlavour[];
  twoTierPriceDelta: number;
  // Extra charge when the customer picks the eggless option (0 = no extra charge).
  egglessPriceDelta?: number;
  addons: CakeAddon[];
  nameOnCakeEnabled: boolean;
  // Per-section admin toggles — undefined means enabled (older records).
  // When flavoursEnabled is false the first flavour applies as the fixed default.
  flavoursEnabled?: boolean;
  weightsEnabled?: boolean;
  tiersEnabled?: boolean;
  addonsEnabled?: boolean;
  referencePhotoEnabled?: boolean;
  egglessOptionEnabled?: boolean;
};

export type Service = {
  _id: string; name: string; price: number; description?: string;
  imageUrl?: string; webImageUrl?: string;
  category?: CategoryObj | string | null;
  subCategory?: { _id: string; name: string } | string | null;
  duration?: number; isActive?: boolean;
  /** From the API; used for real sitemap lastmod values. */
  updatedAt?: string;
  isHighlighted?: boolean; highlightOrder?: number;
  // Cake (Celebration) fields
  customization?: ServiceCustomization | null;
  ingredients?: string[];
  media360?: string[];
  // Web-only photo gallery (admin uploads separately from the app's media360).
  webMedia360?: string[];
  // Website photos for the individual face-waxing area cards. These are
  // managed by the admin on the parent "Face waxing" service.
  faceWaxingAreaImages?: Record<string, string>;
  // Admin toggle: false = app gallery photos don't auto-rotate (app only).
  autoSlideEnabled?: boolean;
  // Seconds each photo stays before sliding to the next, app only (default 3).
  autoSlideSeconds?: number;
  // Same as above, but for the web card carousel — controlled independently.
  webAutoSlideEnabled?: boolean;
  webAutoSlideSeconds?: number;
  minLeadDays?: number;
  isEggless?: boolean;
  cancellationPolicyType?: "BEFORE_SERVICE" | "SINCE_BOOKING";
  sinceBookingTiers?: { maxHoursAfterBooking: number; refundPercent: number }[];
  cancellationTiers?: { minHoursBefore: number; refundPercent: number }[];
  // Free-cancel window for orders placed with under appliesBelowLeadHours of
  // notice (see utils/cancellationPolicyText.getGraceLine).
  cancellationGrace?: {
    allBookingsWindowMinutes?: number;
    windowMinutes?: number;
    appliesBelowLeadHours?: number;
    endsWhenPartnerOnTheWay?: boolean;
  } | null;
  // Set server-side only for cake/Celebration services, only when the
  // customer's location is known — whether a baker covering their area has
  // declared they can make this specific cake. Undefined = unknown/not
  // computed (no location yet, or not a cake service) — never treat as false.
  availableNearby?: boolean;
};

// A cake-style service: customization options configured by the admin.
export const isCakeService = (svc: Service): boolean =>
  Boolean(svc.customization?.flavours && svc.customization.flavours.length > 0);

export type GroupedCategory = {
  id: string; name: string; slug: string; imageUrl: string;
  services: Service[]; minPrice: number;
};

// ─── Category field accessors (category/subCategory can be object or string) ───
export function catName(raw: Service["category"]): string {
  if (!raw) return "";
  if (typeof raw === "string") return raw;
  return raw.name ?? "";
}
export function catSlug(raw: Service["category"]): string {
  if (!raw) return "";
  if (typeof raw === "string") return raw.toLowerCase();
  return raw.slug ?? raw.name?.toLowerCase() ?? "";
}
export function catImage(raw: Service["category"]): string {
  if (!raw || typeof raw === "string") return "";
  return raw.webImageUrl?.trim() || raw.imageUrl || "";
}
export function catId(raw: Service["category"]): string {
  if (!raw || typeof raw === "string") return String(raw ?? "");
  return raw._id ?? "";
}
export function subCatName(raw: Service["subCategory"]): string {
  if (!raw) return "";
  if (typeof raw === "string") return raw;
  return raw.name ?? "";
}

// URL-safe slug used for /category/:slug routing and matching.
export const toUrlSlug = (cat: { slug?: string; name: string }): string =>
  (cat.slug || cat.name || "").toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

// ─── Variant sub-services ─────────────────────────────────────────────────────
// Services under a "<base> options" subcategory (e.g. "AC installation options")
// are variants of a base service and are shown nested inside a picker, matching
// the app — not as their own flat cards.
export const OPTIONS_SUFFIX = " options";
export const isVariantService = (svc: Service): boolean =>
  subCatName(svc.subCategory).trim().toLowerCase().endsWith(OPTIONS_SUFFIX);

// Service names are free text typed by an admin, so any character can show up in
// one. Interpolating that straight into a RegExp turns a name like "AC Repair +"
// into the pattern /\s*+\s*$/ — a SyntaxError that crashes the whole category
// render — while "(Split)" would silently strip the wrong text.
const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Short label for a variant inside its base's picker: "Split AC installation"
// under base "AC installation" → "Split AC". Repair issues keep their own name.
export const variantShortLabel = (variantName: string, baseName: string): string => {
  const lastWord = (baseName.trim().split(/\s+/).pop() || "").toLowerCase();
  if (!lastWord) return variantName;
  const short = variantName.replace(new RegExp(`\\s*${escapeRegExp(lastWord)}\\s*$`, "i"), "").trim();
  return short || variantName;
};

// ─── Grouping + data hook ─────────────────────────────────────────────────────
export function groupIntoCategories(services: Service[]): GroupedCategory[] {
  const map = new Map<string, GroupedCategory>();
  for (const s of services) {
    const id = catId(s.category) || catName(s.category);
    if (!id) continue;
    if (!map.has(id)) {
      map.set(id, {
        id, name: catName(s.category), slug: catSlug(s.category),
        imageUrl: catImage(s.category), services: [], minPrice: Infinity,
      });
    }
    const g = map.get(id)!;
    g.services.push(s);
    if (s.isActive !== false && s.price < g.minPrice) g.minPrice = s.price;
  }
  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
}

// ─── Service catalog store ────────────────────────────────────────────────────
// One shared copy of the catalog for the whole app (it used to be fetched again by every page that
// mounted). It starts from the snapshot the prerendered HTML carries — so the first paint matches the
// server-rendered markup exactly — and is replaced by live data as soon as the API answers.
//
//  * "snapshot": taken at build time. Good enough to render and to add to the cart (it carries
//    every field the cart and cancellation text need) but may be a few hours old.
//  * "live": fetched in this browser, location-aware (availableNearby), always preferred.
export type CatalogScope = "all" | readonly string[]; // "all" or the category slugs the snapshot covers

interface CatalogState { services: Service[]; live: boolean; scope: CatalogScope | null; fetchedAt: number }
let catalog: CatalogState = { services: [], live: false, scope: null, fetchedAt: 0 };
const catalogListeners = new Set<() => void>();
const setCatalog = (next: CatalogState) => { catalog = next; catalogListeners.forEach((fn) => fn()); };
const CATALOG_TTL_MS = 60_000;

/** Seeds the store from build-time data (server render, and the client before hydration). */
export function seedCatalog(services: Service[], scope: CatalogScope): void {
  setCatalog({ services, live: false, scope, fetchedAt: 0 });
}
export function __resetCatalogForTests(): void {
  setCatalog({ services: [], live: false, scope: null, fetchedAt: 0 });
  inFlight = null;
}

let inFlight: Promise<void> | null = null;
function fetchCatalog(): Promise<void> {
  if (inFlight) return inFlight;
  const loc = getSavedLocation();
  const params = new URLSearchParams();
  params.set("includeInactive", "true");
  if (loc?.pincode) params.set("pincode", loc.pincode);
  if (loc?.latitude) params.set("lat", String(loc.latitude));
  if (loc?.longitude) params.set("lng", String(loc.longitude));
  inFlight = client.get(`/api/services?${params.toString()}`)
    .then((res) => {
      const raw = res.data;
      const list: Service[] = Array.isArray(raw) ? raw
        : Array.isArray(raw?.services) ? raw.services
        : Array.isArray(raw?.data) ? raw.data : [];
      setCatalog({ services: list, live: true, scope: "all", fetchedAt: Date.now() });
    })
    .catch(() => {
      // Keep whatever we have (snapshot or an earlier live copy); a failed refresh must not blank the page.
      if (!catalog.live) setCatalog({ ...catalog, fetchedAt: Date.now() });
    })
    .finally(() => { inFlight = null; });
  return inFlight;
}

// Fetches the service catalog and groups it by category. Shared by the home
// landing (category cards) and each category page. Refetches whenever the
// saved location changes (first-run prompt, header picker) so location-scoped
// fields like `availableNearby` are computed for where the customer actually
// is.
//
// `cover`: the category slugs this page needs. A page-specific snapshot (e.g. one category's data
// embedded in its prerendered HTML) is enough to render that page; omit it to require the full catalog.
export function useServices(cover?: readonly string[]) {
  const state = useSyncExternalStore(
    (fn) => { catalogListeners.add(fn); return () => { catalogListeners.delete(fn); }; },
    () => catalog,
    () => catalog,
  );
  useEffect(() => {
    let cancelled = false;
    let idle: number | undefined;
    if (!catalog.live || Date.now() - catalog.fetchedAt > CATALOG_TTL_MS) {
      if (catalog.scope !== null && typeof window.requestIdleCallback === "function") {
        // The page is already showing the build-time catalog: refresh it once the browser is idle (≤3 s) so the
        // 250 KB response does not compete with the first paint.
        idle = window.requestIdleCallback(() => { if (!cancelled) fetchCatalog(); }, { timeout: 3000 });
      } else fetchCatalog();
    }
    const unsubscribe = onLocationChanged(() => { fetchCatalog(); });
    return () => {
      cancelled = true;
      if (idle !== undefined) window.cancelIdleCallback?.(idle);
      unsubscribe();
    };
  }, []);
  const ready =
    state.live || state.scope === "all" ||
    (!!cover && Array.isArray(state.scope) && cover.every((c) => (state.scope as readonly string[]).includes(c)));
  const services = ready ? state.services : [];
  const categories = useMemo(() => groupIntoCategories(services), [services]);
  return { services, categories, loading: !ready };
}
