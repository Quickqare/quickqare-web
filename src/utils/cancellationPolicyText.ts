/**
 * Renders a service's real, admin-configured cancellation policy as
 * human-readable lines — sourced from the same tier data the backend uses to
 * actually compute the refund (utils/pricing.js calculateSinceBookingRefund /
 * booking.controller.js calculateRefund on the backend). Screens previously
 * hardcoded "cancel within 1 hour for 100%, 50% after" regardless of what an
 * admin had actually configured for that service — an admin change made the
 * app's checkout copy quietly false. These helpers can never diverge from the
 * backend because they use the identical tier values and tie-break rules.
 */
export type SinceBookingTier = { maxHoursAfterBooking: number; refundPercent: number };
export type BeforeServiceTier = { minHoursBefore: number; refundPercent: number };

const hourWord = (h: number) => `${h} hour${h === 1 ? "" : "s"}`;

/**
 * SINCE_BOOKING policy (cakes): refund keyed on hours elapsed since the order
 * was PLACED, not time to delivery. Mirrors calculateSinceBookingRefund
 * exactly, including "beyond the last tier, the final (least generous) tier
 * applies forever" — never silently drops to 0%.
 */
export function getSinceBookingPolicyLines(tiers?: SinceBookingTier[] | null): string[] {
  if (!Array.isArray(tiers) || tiers.length === 0) return [];
  const sorted = [...tiers].sort(
    (a, b) => Number(a.maxHoursAfterBooking) - Number(b.maxHoursAfterBooking)
  );

  if (sorted.length === 1) {
    return [`You'll receive a ${Number(sorted[0].refundPercent)}% refund if you cancel this order.`];
  }

  const lines: string[] = [];
  const first = sorted[0];
  lines.push(
    `Cancel within ${hourWord(Number(first.maxHoursAfterBooking))} of booking for a ${Number(first.refundPercent)}% refund.`
  );
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    const isLast = i === sorted.length - 1;
    lines.push(
      isLast
        ? `After ${hourWord(Number(prev.maxHoursAfterBooking))}, cancelling refunds ${Number(cur.refundPercent)}% of the amount paid.`
        : `Cancel between ${hourWord(Number(prev.maxHoursAfterBooking))} and ${hourWord(Number(cur.maxHoursAfterBooking))} after booking for a ${Number(cur.refundPercent)}% refund.`
    );
  }
  return lines;
}

const DEFAULT_BEFORE_SERVICE_TIERS: BeforeServiceTier[] = [
  { minHoursBefore: 24, refundPercent: 100 },
  { minHoursBefore: 4, refundPercent: 75 },
  { minHoursBefore: 1, refundPercent: 50 },
  { minHoursBefore: 0, refundPercent: 25 },
];

/**
 * BEFORE_SERVICE policy (default for everything else): refund keyed on hours
 * remaining until the scheduled service. Falls back to the platform default
 * tiers when the service has none configured — the same fallback
 * calculateRefund applies — so this text can never promise more than the
 * backend will actually pay out.
 */
export function getBeforeServicePolicyLines(tiers?: BeforeServiceTier[] | null): string[] {
  const active = Array.isArray(tiers) && tiers.length > 0 ? tiers : DEFAULT_BEFORE_SERVICE_TIERS;
  const sorted = [...active].sort((a, b) => Number(b.minHoursBefore) - Number(a.minHoursBefore));

  return sorted.map((tier, idx) => {
    const hours = Number(tier.minHoursBefore);
    const percent = Number(tier.refundPercent);
    if (idx === 0) {
      return `More than ${hourWord(hours)} before your scheduled time: ${percent}% refund.`;
    }
    const prevHours = Number(sorted[idx - 1].minHoursBefore);
    return hours > 0
      ? `Between ${hourWord(hours)} and ${hourWord(prevHours)} before: ${percent}% refund.`
      : `Less than ${hourWord(prevHours)} before your scheduled time: ${percent}% refund.`;
  });
}

/** Cake lead-time note — "orders must be placed at least N day(s) before delivery." */
export function getLeadTimeLine(minLeadDays?: number | null): string | null {
  const n = Math.max(Number(minLeadDays) || 0, 0);
  if (n <= 0) return null;
  return `Cakes are baked to order, so orders must be placed at least ${n} day${n === 1 ? "" : "s"} before delivery.`;
}

// Mirrors GRACE_MAX_SHARE_OF_LEAD in the backend's cancellationGrace.service.js.
const GRACE_MAX_SHARE_OF_LEAD = 0.25;

export type CancellationGrace = {
  allBookingsWindowMinutes?: number;
  windowMinutes?: number;
  appliesBelowLeadHours?: number;
  endsWhenPartnerOnTheWay?: boolean;
};

/** Free-cancel abuse limit from /api/app-config (freeCancelLimit 0 = none). */
export type FreeCancelLimit = {
  freeCancelLimit?: number;
  freeCancelLimitDays?: number;
  /** Admin rule: the window also closes once a professional is assigned. */
  freeCancelEndsOnAssign?: boolean;
} | null | undefined;

export const windowWord = (minutes: number) =>
  minutes % 60 === 0 ? hourWord(minutes / 60) : `${minutes} minutes`;

const shortWindowWord = (minutes: number) =>
  minutes % 60 === 0 ? `${minutes / 60} hr` : `${minutes} min`;

// Every-booking and last-minute windows, with the older "threshold 0 = every
// booking" setting folded into the every-booking one.
function resolveGrace(grace?: CancellationGrace | null) {
  let everyBooking = Number(grace?.allBookingsWindowMinutes) || 0;
  let lastMinute = Number(grace?.windowMinutes) || 0;
  const threshold = Number(grace?.appliesBelowLeadHours) || 0;
  if (lastMinute > 0 && threshold === 0) {
    everyBooking = Math.max(everyBooking, lastMinute);
    lastMinute = 0;
  }
  if (lastMinute <= everyBooking) lastMinute = 0;
  return { everyBooking, lastMinute, threshold };
}

/**
 * One grace config for a whole cart — the most generous across its services,
 * as the backend merges them when the booking is made (createGraceCollector).
 */
export function mergeCancellationGrace(list: (CancellationGrace | null | undefined)[]): CancellationGrace | null {
  let all = 0;
  let lastMinute = 0;
  let threshold = 0;
  let endsOnTheWay = true;
  let any = false;
  for (const g of list) {
    const r = resolveGrace(g);
    if (r.everyBooking <= 0 && r.lastMinute <= 0) continue;
    any = true;
    all = Math.max(all, r.everyBooking);
    if (r.lastMinute > 0) {
      lastMinute = Math.max(lastMinute, r.lastMinute);
      threshold = Math.max(threshold, r.threshold);
    }
    if (g?.endsWhenPartnerOnTheWay === false) endsOnTheWay = false;
  }
  if (!any) return null;
  return {
    allBookingsWindowMinutes: all,
    windowMinutes: lastMinute,
    appliesBelowLeadHours: threshold,
    endsWhenPartnerOnTheWay: endsOnTheWay,
  };
}

/**
 * Free-cancel ("grace") line — mirrors the backend rule
 * (services/cancellationGrace.service.js, applied when the booking is made):
 * every booking gets allBookingsWindowMinutes from booking to cancel at 100%;
 * one placed with under appliesBelowLeadHours of notice gets windowMinutes if
 * longer (threshold 0 = the older "every booking" setting). The window closes
 * once the professional sets off unless endsWhenPartnerOnTheWay is false, and
 * isn't given past the customer's free-cancel limit.
 */
export function getGraceLine(grace?: CancellationGrace | null, limit?: FreeCancelLimit): string | null {
  const { everyBooking, lastMinute, threshold } = resolveGrace(grace);
  if (everyBooking <= 0 && lastMinute <= 0) return null;
  const untilDeparture =
    grace?.endsWhenPartnerOnTheWay !== false ? ", until your professional sets off" : "";
  let line: string;
  if (lastMinute > 0) {
    line = everyBooking > 0
      ? `You get ${windowWord(everyBooking)} after booking to cancel for a full refund (${windowWord(lastMinute)} if you book less than ${hourWord(threshold)} before your slot)${untilDeparture}.`
      : `Booking less than ${hourWord(threshold)} before your slot? You get ${windowWord(lastMinute)} after booking to cancel for a full refund${untilDeparture}.`;
  } else {
    line = `You get ${windowWord(everyBooking)} after booking to cancel for a full refund${untilDeparture}.`;
  }
  const max = Number(limit?.freeCancelLimit) || 0;
  if (max > 0) {
    const days = Number(limit?.freeCancelLimitDays) || 30;
    line += ` Not available once you've used free cancellation ${max} time${max === 1 ? "" : "s"} in ${days} days.`;
  }
  return line;
}

/**
 * Short checkout badge — "Free cancellation for 15 min". Uses the window this
 * booking would actually get: the last-minute one when the chosen slot starts
 * within the threshold (leadHours = hours from now to the slot).
 */
export function getFreeCancelBadge(grace?: CancellationGrace | null, leadHours?: number | null): string | null {
  const { everyBooking, lastMinute, threshold } = resolveGrace(grace);
  const isLastMinute =
    lastMinute > 0 && leadHours !== null && leadHours !== undefined && leadHours < threshold;
  const minutes = isLastMinute ? lastMinute : everyBooking;
  if (minutes <= 0) return null;
  return `Free cancellation for ${shortWindowWord(minutes)} after booking`;
}

// Mirrors the backend's isFreeCancelActive (services/cancellationGrace.service.js)
// and cancelBookingByUser — which refunds nothing once the professional has
// arrived, whatever the window says.
const PARTNER_DEPARTED_STATUSES = ["ON_THE_WAY", "ARRIVED", "IN_PROGRESS", "COMPLETED"];
const NO_FREE_CANCEL_STATUSES = ["ARRIVED", "IN_PROGRESS", "COMPLETED", "CANCELLED"];

type GraceBooking = {
  status?: string;
  freeCancelUntil?: string | Date | null;
  scheduledStartAt?: string | Date | null;
  freeCancelEndsOnPartnerDeparture?: boolean;
  freeCancelEndsOnPartnerAssigned?: boolean;
  payment?: { status?: string } | null;
} | null | undefined;

/** Whether cancelling this paid booking now refunds 100% (free-cancel window). */
export function isFreeCancelActive(booking: GraceBooking, now = Date.now()): boolean {
  if (!booking?.freeCancelUntil || booking.payment?.status !== "PAID") return false;
  if (NO_FREE_CANCEL_STATUSES.includes(String(booking.status))) return false;
  if (now > new Date(booking.freeCancelUntil).getTime()) return false;
  const startMs = booking.scheduledStartAt ? new Date(booking.scheduledStartAt).getTime() : NaN;
  if (Number.isFinite(startMs) && now >= startMs) return false;
  if (
    booking.freeCancelEndsOnPartnerDeparture &&
    PARTNER_DEPARTED_STATUSES.includes(String(booking.status))
  ) {
    return false;
  }
  if (
    booking.freeCancelEndsOnPartnerAssigned &&
    ["ASSIGNED", "CONFIRMED", "PARTNER_ACCEPTED", ...PARTNER_DEPARTED_STATUSES].includes(String(booking.status))
  ) {
    return false;
  }
  return true;
}

/** "3:45 PM" */
export function formatClockTime(value: string | Date): string {
  const d = new Date(value);
  const hh = d.getHours() % 12 || 12;
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm} ${d.getHours() >= 12 ? "PM" : "AM"}`;
}

/**
 * Picks the right policy branch for a service and renders it end to end —
 * the one function screens actually call.
 */
export function getCancellationPolicyLines(service?: {
  cancellationPolicyType?: "BEFORE_SERVICE" | "SINCE_BOOKING";
  sinceBookingTiers?: SinceBookingTier[];
  cancellationTiers?: BeforeServiceTier[];
  cancellationGrace?: CancellationGrace | null;
} | null, limit?: FreeCancelLimit): string[] {
  let lines: string[] = [];
  if (service?.cancellationPolicyType === "SINCE_BOOKING") {
    lines = getSinceBookingPolicyLines(service.sinceBookingTiers);
  }
  if (!lines.length) {
    lines = getBeforeServicePolicyLines(service?.cancellationTiers);
  }
  const graceLine = getGraceLine(service?.cancellationGrace, limit);
  return graceLine ? [...lines, graceLine] : lines;
}

/* ── Refund schedule for checkout ───────────────────────────────────────────
 * What cancelling THIS booking would pay back, as clock times and rupees.
 * Mirrors the backend: mergeCancellationTiers + calculateRefund
 * (booking.controller.js) and computeFreeCancelFields
 * (services/cancellationGrace.service.js).
 */
type RefundService = {
  cancellationTiers?: BeforeServiceTier[] | null;
  cancellationGrace?: CancellationGrace | null;
};

export type RefundSchedule = {
  /** In time order: cancel before `until` and `amount` comes back. */
  steps: { until: Date; percent: number; amount: number }[];
  /** True when the full-refund deadline comes from the after-booking window. */
  freeFromGrace: boolean;
  endsWhenPartnerSetsOff: boolean;
};

export function getRefundSchedule(
  services: RefundService[],
  slotStart: Date,
  total: number,
  now = Date.now()
): RefundSchedule | null {
  const slot = slotStart.getTime();
  if (!services.length || !Number.isFinite(slot) || !(total > 0)) return null;

  // Several services: the most generous percentage at each threshold.
  const byHours = new Map<number, number>();
  for (const service of services) {
    for (const t of service.cancellationTiers || []) {
      const hours = Number(t.minHoursBefore);
      byHours.set(hours, Math.max(byHours.get(hours) ?? 0, Number(t.refundPercent)));
    }
  }
  if (!byHours.size) {
    for (const t of DEFAULT_BEFORE_SERVICE_TIERS) byHours.set(t.minHoursBefore, t.refundPercent);
  }
  // The server always applies a 0-hour floor.
  if (![...byHours.keys()].some((h) => h <= 0)) {
    byHours.set(0, DEFAULT_BEFORE_SERVICE_TIERS[DEFAULT_BEFORE_SERVICE_TIERS.length - 1].refundPercent);
  }
  const tierSteps = [...byHours.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([hours, percent]) => ({ until: slot - hours * 36e5, percent }))
    .filter((s) => s.until > now);

  let freeUntil = Math.max(0, ...tierSteps.filter((s) => s.percent >= 100).map((s) => s.until));

  const grace = mergeCancellationGrace(services.map((s) => s.cancellationGrace));
  const { everyBooking, lastMinute, threshold } = resolveGrace(grace);
  const minutes = lastMinute > 0 && (slot - now) / 36e5 < threshold ? lastMinute : everyBooking;
  // Mirrors the backend: the window is at most a quarter of the notice given,
  // and a slot that is already due gets no window.
  const graceRaw = minutes > 0 ? Math.min(now + minutes * 60000, now + (slot - now) * GRACE_MAX_SHARE_OF_LEAD) : 0;
  const graceEnd = graceRaw > now ? graceRaw : 0;
  const freeFromGrace = graceEnd > freeUntil;
  if (freeFromGrace) freeUntil = graceEnd;

  const raw = [
    ...(freeUntil ? [{ until: freeUntil, percent: 100 }] : []),
    ...tierSteps.filter((s) => s.percent < 100 && s.until > freeUntil),
  ];
  const steps = raw
    // Neighbouring steps that pay the same are one step.
    .filter((s, i) => raw[i + 1]?.percent !== s.percent)
    .map((s) => ({
      until: new Date(s.until),
      percent: s.percent,
      amount: Math.round((total * s.percent) / 100),
    }));
  if (!steps.length) return null;

  return {
    steps,
    freeFromGrace,
    endsWhenPartnerSetsOff: grace?.endsWhenPartnerOnTheWay !== false,
  };
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "4:00 PM today" / "Fri, 11 Dec, 2:00 PM" */
export function formatDeadline(value: Date, now = Date.now()): string {
  const time = formatClockTime(value);
  if (value.toDateString() === new Date(now).toDateString()) return `${time} today`;
  return `${WEEKDAYS[value.getDay()]}, ${value.getDate()} ${MONTHS[value.getMonth()]}, ${time}`;
}

/** The words on the checkout card: headline, table, small print. */
export function describeRefundSchedule(
  schedule: RefundSchedule,
  limit?: FreeCancelLimit,
  now = Date.now()
) {
  const [first] = schedule.steps;
  const free = first.percent >= 100;
  const headline = free
    ? `Free cancellation until ${formatDeadline(first.until, now)}`
    : first.amount > 0
    ? `Cancel before ${formatDeadline(first.until, now)} to get ₹${first.amount} back`
    : "No refund if you cancel this booking";

  const rows = schedule.steps.map((s) => ({
    when: `Before ${formatDeadline(s.until, now)}`,
    back: s.percent >= 100 ? `₹${s.amount} (full)` : s.amount > 0 ? `₹${s.amount}` : "No refund",
  }));
  rows.push({ when: "Later, or once our professional arrives", back: "No refund" });

  const notes: string[] = [];
  if (schedule.freeFromGrace) {
    if (limit?.freeCancelEndsOnAssign) {
      notes.push("Free cancellation ends as soon as a professional is assigned, or if they set off.");
    } else if (schedule.endsWhenPartnerSetsOff) {
      notes.push("Free cancellation ends sooner if your professional sets off.");
    }
    const max = Number(limit?.freeCancelLimit) || 0;
    if (max > 0) {
      const days = Number(limit?.freeCancelLimitDays) || 30;
      notes.push(
        `The after-booking free window isn't given once you've used it ${max} time${max === 1 ? "" : "s"} in ${days} days.`
      );
    }
  }
  return { headline, rows, notes };
}
