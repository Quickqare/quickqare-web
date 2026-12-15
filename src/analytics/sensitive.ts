// Screens that must never be session-recorded or described to analytics beyond a
// bare path. Login/OTP and address/booking forms also appear as MODALS on public
// pages — those are covered by data-clarity-mask on the modal roots, not by this list.

const SENSITIVE_PREFIXES = [
  "/cart",
  "/bookings", // list + /bookings/:id (addresses, partner details, payment status)
  "/profile",
  "/complaints",
  "/referral",
  "/delete-account",
  "/register-professional", // lead form: name + phone
];

export function isSensitivePath(pathname: string): boolean {
  const p = pathname.toLowerCase();
  return SENSITIVE_PREFIXES.some((x) => p === x || p.startsWith(x + "/"));
}
