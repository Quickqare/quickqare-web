// Build-time public data (service catalog, legal policies) that is rendered into the static HTML and
// handed to the browser inside the same page, so the first client render matches the server markup.
//
// The data is a SNAPSHOT of the live API taken when the site was built. The browser always re-fetches
// live data and replaces it; the snapshot is never presented as current beyond the first paint, and a
// build that cannot get the data does not publish an indexable page without it (see scripts/prerender.mjs).

import type { Service, CatalogScope } from "../lib/catalog";

export type PolicyType = "privacy" | "terms" | "refund" | "anti_discrimination";
export const POLICY_TYPES: readonly PolicyType[] = ["privacy", "terms", "refund", "anti_discrimination"];

export interface PublicPolicy {
  /** Plain text (tags stripped), exactly what the policy page renders. */
  content: string;
  /** From the API (`updatedAt`) when it provides one; never invented. */
  updatedAt?: string;
}

export interface EmbeddedData {
  /** ISO time the snapshot was taken at build. */
  generatedAt?: string;
  services?: Service[];
  /** Public subset of /api/app-config (contact details, social links, home theme). */
  appConfig?: unknown;
  scope?: CatalogScope;
  policy?: { type: PolicyType; value: PublicPolicy };
}

export const EMBED_ID = "__QQ_DATA__";

/** Policy text as the page shows it: markup removed, trimmed. One implementation for build and browser. */
export function policyText(raw: unknown): string {
  return String(raw ?? "").replace(/<[^>]+>/g, "").trim();
}

const policies: Partial<Record<PolicyType, PublicPolicy>> = {};
export const getPolicy = (t: PolicyType): PublicPolicy | undefined => policies[t];
export const seedPolicy = (t: PolicyType, p: PublicPolicy): void => { policies[t] = p; };
export const __resetPolicyForTests = (): void => { for (const k of Object.keys(policies)) delete policies[k as PolicyType]; };

let snapshotTime: string | undefined;
export const getSnapshotTime = (): string | undefined => snapshotTime;
export const setSnapshotTime = (t: string | undefined): void => { snapshotTime = t; };

/** Escapes a JSON document for use inside <script type="application/json">. */
export function serializeEmbedded(d: EmbeddedData): string {
  return JSON.stringify(d).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

/** Browser: reads the data block written by the prerender (null on client-only shells). */
export function readEmbeddedData(): EmbeddedData | null {
  if (typeof document === "undefined") return null;
  const el = document.getElementById(EMBED_ID);
  if (!el?.textContent) return null;
  try {
    return JSON.parse(el.textContent) as EmbeddedData;
  } catch {
    return null;
  }
}
