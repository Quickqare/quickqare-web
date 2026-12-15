// Scrubbing for anything that is about to enter the data layer.

const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;

/** True if the text looks like an email address or contains a phone-length digit run. */
export function containsPii(text: string): boolean {
  if (EMAIL.test(text)) return true;
  // Ignore separators so "98765 43210" and "+91-98765-43210" are caught too.
  return /\d{10,}/.test(text.replace(/[\s().+-]/g, ""));
}

function scrub(text: string): string {
  return text
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[redacted]")
    .replace(/\+?\d[\d\s().-]{8,}\d/g, (m) => (m.replace(/\D/g, "").length >= 10 ? "[redacted]" : m));
}

// Booking ids, tokens, anything that looks like an identifier rather than a route word.
const ID_SEGMENT = /^(?:[0-9a-f]{16,}|[A-Za-z0-9_-]{20,}|\d{5,})$/i;

/**
 * Path only (no query string, no hash), with identifier-looking segments replaced
 * by ":id" — /bookings/65f1c0… → /bookings/:id.
 */
export function sanitizePath(pathname: string): string {
  const path = String(pathname || "/").split(/[?#]/)[0] || "/";
  const segs = path.split("/").map((seg) => {
    let s = seg;
    try {
      s = decodeURIComponent(seg);
    } catch {
      /* keep raw */
    }
    if (!s) return "";
    if (ID_SEGMENT.test(s) || containsPii(s)) return ":id";
    return seg.slice(0, 60);
  });
  const out = segs.join("/") || "/";
  return (out.startsWith("/") ? out : "/" + out).slice(0, 200);
}

/** Page title with PII scrubbed and length capped. */
export function sanitizeTitle(title: string): string {
  return scrub(String(title || "")).replace(/\s+/g, " ").trim().slice(0, 120);
}
