// Screens that must never be session-recorded or described to analytics beyond a
// bare path. Login/OTP and address/booking forms also appear as MODALS on public
// pages — those are covered by data-clarity-mask on the modal roots, not by this list.
//
// Under the default "block" route policy (see config.ts) nothing at all is measured on
// these routes: GA4's automatic events (user_engagement) read the raw browser URL and
// cannot be sanitised at the source, so the only guarantee is to not measure.

const SENSITIVE_PREFIXES = [
  "/cart",
  "/bookings", // list + /bookings/:id (addresses, partner details, payment status)
  "/profile",
  "/complaints",
  "/referral",
  "/delete-account",
  "/register-professional", // lead form: name + phone
];

/** Lower-cased, percent-decoded, duplicate slashes collapsed — so /%42ookings and //bookings still match. */
function normalise(pathname: string): string {
  let p = String(pathname || "/").split(/[?#]/)[0];
  try {
    p = decodeURIComponent(p);
  } catch {
    /* keep raw */
  }
  return p.toLowerCase().replace(/\/{2,}/g, "/");
}

export function isSensitivePath(pathname: string): boolean {
  const p = normalise(pathname);
  return SENSITIVE_PREFIXES.some((x) => p === x || p.startsWith(x + "/"));
}
