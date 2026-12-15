// Single switch + IDs for the analytics layer.
//
// Everything is OFF unless VITE_ANALYTICS_ENABLED=true is set at build time, so
// merging this code cannot start tracking by accident. Flip it only after the
// privacy sign-off and the GTM Preview checks in docs/analytics-phase-2b.md.
//
// Read at call time (not module load) so tests can stub the env.

/** The verified QuickQare web container. */
export const DEFAULT_GTM_ID = "GTM-P8PMLQMK";

/**
 * GTM-MNV6NKTQ is the container Google auto-created around the GA4 stream. It
 * must never be installed next to GTM-P8PMLQMK (GA4 would load twice).
 */
const BLOCKED_GTM_IDS = new Set(["GTM-MNV6NKTQ"]);

export function isAnalyticsEnabled(): boolean {
  return import.meta.env.VITE_ANALYTICS_ENABLED === "true";
}

/** Returns the GTM container id to load, or null if it is malformed or blocked. */
export function getGtmId(): string | null {
  const id = (import.meta.env.VITE_GTM_ID || DEFAULT_GTM_ID).trim();
  if (!/^GTM-[A-Z0-9]{4,12}$/.test(id) || BLOCKED_GTM_IDS.has(id)) return null;
  return id;
}

/** The GA4 web stream. Used for the documented per-property opt-out switch (ga-disable-<ID>). */
export const GA_MEASUREMENT_ID = "G-94PTJWTMBP";

/**
 * What to do on sensitive routes (cart, bookings, profile …):
 *  - "block" (default): nothing is measured there — GA4 is switched off for the property the
 *    moment the visitor navigates in, and switched back on when they leave.
 *  - "sanitised": measure with the sanitised path only. Choose this ONLY after the GTM
 *    Preview check in docs/ga4-automatic-events-privacy.md proves user_engagement carries the
 *    sanitised location on the real container.
 */
export function sensitiveRoutePolicy(): "block" | "sanitised" {
  return import.meta.env.VITE_ANALYTICS_SENSITIVE_ROUTES === "sanitised" ? "sanitised" : "block";
}
