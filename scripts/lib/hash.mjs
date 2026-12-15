// FNV-1a (32-bit) of a URL, base-36. MUST stay identical to src/lib/imageVariants.ts (a unit test compares them).
export function imageHash(url) {
  let h = 0x811c9dc5;
  for (let i = 0; i < url.length; i++) {
    h ^= url.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36).padStart(7, "0");
}
