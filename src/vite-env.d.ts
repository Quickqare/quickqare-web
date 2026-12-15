/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "true" turns on the consent banner, GTM loading and event tracking. Off by default. */
  readonly VITE_ANALYTICS_ENABLED?: string;
  /** Overrides the default GTM container (GTM-P8PMLQMK). */
  readonly VITE_GTM_ID?: string;
  /** Consent lifetime in days before the banner asks again (default 180). */
  readonly VITE_CONSENT_MAX_AGE_DAYS?: string;
}
