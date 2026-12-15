/**
 * The reasons offered when a customer cancels. The list is the admin's
 * (Admin → Cancellations, delivered in /api/app-config); this is what shows
 * until it arrives, or from a server that doesn't send one.
 */
export const DEFAULT_CANCEL_REASONS: readonly string[] = [
  "Change of plans",
  "Booked by mistake",
  "Found another provider",
  "Need a different date or time",
  "Wrong address or details",
  "Taking too long to confirm",
  "Other",
];

export const isOtherReason = (reason: string): boolean => reason.trim().toLowerCase() === "other";

/** The text sent to the server: the chosen reason, or "Other: …" with what they typed. */
export const cancelReasonText = (reason: string, detail: string): string => {
  const extra = detail.trim().replace(/\s+/g, " ").slice(0, 120);
  return isOtherReason(reason) && extra ? `${reason.trim()}: ${extra}` : reason.trim();
};

export const reasonsOrDefault = (reasons?: readonly string[] | null): string[] => {
  const list = (Array.isArray(reasons) ? reasons : []).filter((r) => typeof r === "string" && r.trim());
  return list.length >= 2 ? [...list] : [...DEFAULT_CANCEL_REASONS];
};
