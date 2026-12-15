// Loads Razorpay Checkout only when a payment is about to start.
//
// Previously checkout.js was a <script> in index.html, so every page view contacted
// checkout.razorpay.com, embedded an api.razorpay.com iframe and set Razorpay's
// rzp_unified_session_id cookie — before the visitor had done anything payment related
// and regardless of their cookie choice. Now nothing from Razorpay is requested until
// loadRazorpay() is called from the pay flow (BookingModal / estimate payment).
//
// The promise is cached so a second payment reuses the script; a failed load is NOT
// cached, so the retry button works after an ad blocker is switched off.

export const RAZORPAY_SCRIPT_URL = "https://checkout.razorpay.com/v1/checkout.js";
const LOAD_TIMEOUT_MS = 15000;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type RazorpayConstructor = new (options: any) => { open: () => void };

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

let pending: Promise<RazorpayConstructor> | null = null;

/** Resolves with the Razorpay constructor; rejects if the script cannot be loaded. */
export function loadRazorpay(): Promise<RazorpayConstructor> {
  if (typeof window === "undefined") return Promise.reject(new Error("no window"));
  if (typeof window.Razorpay === "function") return Promise.resolve(window.Razorpay);
  if (pending) return pending;

  pending = new Promise<RazorpayConstructor>((resolve, reject) => {
    const s = document.createElement("script");
    let timer: ReturnType<typeof setTimeout>;
    const fail = (why: string) => {
      clearTimeout(timer);
      s.remove(); // a stale tag would make a retry think the script is on its way
      pending = null;
      reject(new Error(why));
    };
    s.src = RAZORPAY_SCRIPT_URL;
    s.async = true;
    s.setAttribute("data-qq-razorpay", "1");
    s.onload = () => {
      clearTimeout(timer);
      if (typeof window.Razorpay === "function") resolve(window.Razorpay);
      else fail("Razorpay did not initialise");
    };
    s.onerror = () => fail("Razorpay script failed to load");
    timer = setTimeout(() => fail("Razorpay script timed out"), LOAD_TIMEOUT_MS);
    document.head.appendChild(s);
  });
  return pending;
}

export const PAYMENT_LOAD_ERROR =
  "Couldn't load the payment window. Disable any ad blocker for this site and try again.";

export function __resetRazorpayForTests(): void {
  pending = null;
}
