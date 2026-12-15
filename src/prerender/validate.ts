// Validation of the build-time API snapshot BEFORE anything is rendered or published.
//
// The prerender publishes whatever it is given, so a half-empty or malformed API answer must be stopped here:
// an "error" aborts a strict (CI) build and keeps the last good release live; a "warning" is reported.
// Pure functions: unit-tested, no I/O.

import type { Snapshot } from "./plan";
import { POLICY_TYPES } from "../data/publicData";
import { groupIntoCategories, toUrlSlug, type Service } from "../lib/catalog";
import { publicCategories } from "../lib/publicCatalog";

export interface PreviousRelease {
  /** From the previously deployed release's report. */
  services?: number;
  publicCategories?: string[];
  sitemapUrls?: string[];
}

export interface SnapshotIssues {
  errors: string[];
  warnings: string[];
  /** The snapshot with malformed services removed (never "repaired"). */
  cleaned: Snapshot;
  stats: { services: number; activeServices: number; publicCategories: string[] };
}

const isHttps = (u: unknown): u is string => typeof u === "string" && /^https:\/\/[^\s"'<>]+$/i.test(u.trim());
const EMAIL = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/;
const PHONE = /^[+\d][\d\s().-]{5,24}$/;

/** True when the service is complete enough to publish. */
export function serviceProblem(s: unknown): string | null {
  const x = s as Partial<Service> & Record<string, unknown>;
  if (!x || typeof x !== "object") return "not an object";
  if (typeof x._id !== "string" || !x._id) return "missing _id";
  if (typeof x.name !== "string" || !x.name.trim() || x.name.length > 200) return "missing or oversized name";
  if (typeof x.price !== "number" || !Number.isFinite(x.price) || x.price < 0 || x.price > 1_000_000) return "invalid price";
  if (x.description !== undefined && (typeof x.description !== "string" || x.description.length > 5000)) return "invalid description";
  for (const k of ["imageUrl", "webImageUrl"] as const) {
    const v = x[k];
    if (v !== undefined && v !== null && v !== "" && !isHttps(v)) return `${k} is not an https URL`;
  }
  return null;
}

export function validateSnapshot(snap: Snapshot, previous?: PreviousRelease | null): SnapshotIssues {
  const errors: string[] = [];
  const warnings: string[] = [];

  // Services
  let services: Service[] | null = null;
  if (snap.services === null) {
    errors.push("service catalog missing");
  } else if (!Array.isArray(snap.services)) {
    errors.push("service catalog is not a list");
  } else {
    services = [];
    let bad = 0;
    for (const s of snap.services) {
      const p = serviceProblem(s);
      if (p) {
        bad++;
        warnings.push(`service ${(s as { _id?: string })?._id ?? "?"} dropped: ${p}`);
      } else services.push(s);
    }
    if (snap.services.length > 0 && bad / snap.services.length > 0.1) errors.push(`${bad} of ${snap.services.length} services are malformed (>10%)`);
    if (snap.services.length === 0) errors.push("service catalog is empty");
  }
  const cleaned: Snapshot = { ...snap, services };
  const grouped = services ? groupIntoCategories(services) : [];
  const pubCats = publicCategories(grouped).map((c) => toUrlSlug(c));
  const active = (services ?? []).filter((s) => s.isActive !== false).length;
  if (services && services.length && active === 0) errors.push("no active service in the catalog");
  if (services && services.length && pubCats.length === 0) errors.push("no public category would be published");

  // Policies
  for (const t of POLICY_TYPES) {
    const p = snap.policies?.[t];
    if (!p) errors.push(`policy "${t}" missing`);
    else if (typeof p.content !== "string" || p.content.trim().length < 100) errors.push(`policy "${t}" is empty or implausibly short (${p.content?.trim().length ?? 0} chars)`);
    else if (p.content.length > 300_000) errors.push(`policy "${t}" is implausibly long`);
    else if (p.updatedAt && !Number.isFinite(Date.parse(p.updatedAt))) warnings.push(`policy "${t}" has an unparseable updatedAt`);
  }

  // Public app config
  const cfg = snap.appConfig as { contactInfo?: { email?: string; phone?: string }; socialLinks?: Record<string, string>; homeTheme?: { categoryIcons?: Record<string, unknown>; promoIconUrl?: unknown } } | null;
  if (!cfg) errors.push("app-config missing");
  else {
    const { email, phone } = cfg.contactInfo ?? {};
    if (email && !EMAIL.test(email)) errors.push("contact email is malformed");
    if (phone && !PHONE.test(phone)) errors.push("contact phone is malformed");
    if (!email && !phone) warnings.push("no contact details configured");
    for (const [k, v] of Object.entries(cfg.socialLinks ?? {})) if (v && !isHttps(v)) warnings.push(`social link ${k} is not an https URL (it will not be linked)`);
    for (const [k, v] of Object.entries(cfg.homeTheme?.categoryIcons ?? {})) if (typeof v === "string" && /^[a-z]+:/i.test(v) && !isHttps(v) && v !== "") warnings.push(`theme icon ${k} is not an https URL`);
  }

  // Freshness
  const age = Date.now() - Date.parse(snap.generatedAt);
  if (!Number.isFinite(age)) errors.push("snapshot has no valid generatedAt");
  else if (age > 24 * 3600_000) errors.push(`snapshot is ${(age / 3600_000).toFixed(0)} h old (limit 24 h)`);
  else if (age < -5 * 60_000) errors.push("snapshot is dated in the future");

  // Shrink guard against what is live today: a sudden large drop is far more likely a partial API answer than a decision.
  if (previous && services) {
    if (previous.services && previous.services >= 10 && services.length < previous.services * 0.5) {
      errors.push(`catalog shrank from ${previous.services} to ${services.length} services (>50%) — likely a partial API response`);
    }
    if (previous.publicCategories && previous.publicCategories.length >= 2 && pubCats.length < previous.publicCategories.length * 0.5) {
      errors.push(`public categories fell from ${previous.publicCategories.length} to ${pubCats.length}`);
    }
    for (const gone of (previous.publicCategories ?? []).filter((c) => !pubCats.includes(c))) {
      warnings.push(`category "${gone}" is no longer public: /category/${gone} will answer 404 (add a redirect only if an equivalent page exists)`);
    }
  }
  return { errors, warnings, cleaned, stats: { services: services?.length ?? 0, activeServices: active, publicCategories: pubCats } };
}
