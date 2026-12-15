import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { isAnalyticsEnabled } from "../analytics/config";
import {
  acceptAll,
  onOpenConsentPreferences,
  rejectNonEssential,
  saveConsent,
} from "./consent";
import { useConsent } from "./useConsent";

// Cookie/analytics choices. Mounted once in App. Uses the site's own tokens
// (card, btn-primary, btn-outline, text-ink/muted, primary) so it reads as part
// of QuickQare rather than a bolt-on.
//
// Layout notes:
//  - A compact card pinned to the bottom, NOT a modal and NOT a full-width bar:
//    the page behind stays scrollable and usable, and the real booking modals
//    (z-50) sit above it.
//  - Reject sits next to Accept at the same size and weight, so refusing is as
//    easy as agreeing.
//  - Not choosing is the same as rejecting: nothing is collected until a choice.

export default function ConsentBanner() {
  const enabled = isAnalyticsEnabled();
  const consent = useConsent();
  const [reopened, setReopened] = useState(false); // opened on purpose via "Cookie settings"
  const [manage, setManage] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const [advertising, setAdvertising] = useState(false);
  const titleId = useId();
  const descId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const returnFocusTo = useRef<HTMLElement | null>(null);

  const visible = enabled && (consent === null || reopened);

  // Footer "Cookie settings" link (and window.qqOpenConsent) → reopen with the saved choice.
  useEffect(() => {
    if (!enabled) return;
    const open = () => {
      returnFocusTo.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setManage(true);
      setReopened(true);
    };
    const off = onOpenConsentPreferences(open);
    window.qqOpenConsent = open;
    return () => {
      off();
      if (window.qqOpenConsent === open) delete window.qqOpenConsent;
    };
  }, [enabled]);

  // Whenever the panel is shown, or the saved choice changes (e.g. in another tab),
  // the toggles mirror what is actually stored.
  useEffect(() => {
    if (!visible) return;
    setAnalytics(consent?.analytics === true);
    setAdvertising(consent?.advertising === true);
  }, [visible, consent]);

  // Another tab decided while this one was showing the first-visit banner.
  useEffect(() => {
    if (consent !== null && !reopened) setManage(false);
  }, [consent, reopened]);

  const close = useCallback(() => {
    setReopened(false);
    setManage(false);
    const el = returnFocusTo.current;
    returnFocusTo.current = null;
    if (el && document.contains(el)) el.focus();
  }, []);

  // A deliberate reopen moves focus into the panel; the passive first-visit banner never steals it.
  useEffect(() => {
    if (visible && reopened) headingRef.current?.focus();
  }, [visible, reopened]);

  // Escape dismisses a deliberately-opened panel (the saved choice is untouched).
  useEffect(() => {
    if (!visible || !reopened) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [visible, reopened, close]);

  if (!visible) return null;

  const decide = (fn: () => unknown) => () => {
    fn();
    close();
  };

  return (
    <div className="fixed inset-x-0 bottom-0 z-[45] px-3 pb-3 sm:px-4 sm:pb-4 pointer-events-none">
      <div
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        aria-describedby={descId}
        data-testid="consent-banner"
        className="card pointer-events-auto mx-auto w-full max-w-2xl p-4 sm:p-5 shadow-2xl max-h-[85vh] overflow-y-auto"
      >
        <h2 id={titleId} ref={headingRef} tabIndex={-1} className="text-base font-bold text-ink outline-none">
          Your privacy choices
        </h2>
        <p id={descId} className="mt-1 text-sm text-muted leading-relaxed">
          We use essential storage to run your bookings. With your permission we also use analytics to improve
          QuickQare and, separately, advertising measurement. You can change this any time from “Cookie settings”
          in the footer. <Link to="/privacy-policy" className="text-primary font-semibold hover:underline">Privacy policy</Link>
        </p>

        {manage && (
          <div className="mt-3 space-y-1" role="group" aria-label="Cookie preferences">
            <label className="flex items-start gap-3 min-h-[44px] py-2 text-sm text-ink">
              <input type="checkbox" checked disabled className="mt-0.5 h-5 w-5 accent-primary" />
              <span>
                <span className="font-semibold">Essential</span> — login, cart and bookings. Always on.
              </span>
            </label>
            <label className="flex items-start gap-3 min-h-[44px] py-2 text-sm text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={analytics}
                onChange={(e) => setAnalytics(e.target.checked)}
                className="mt-0.5 h-5 w-5 accent-primary"
              />
              <span>
                <span className="font-semibold">Analytics</span> — which pages are used, so we can improve the site.
              </span>
            </label>
            <label className="flex items-start gap-3 min-h-[44px] py-2 text-sm text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={advertising}
                onChange={(e) => setAdvertising(e.target.checked)}
                className="mt-0.5 h-5 w-5 accent-primary"
              />
              <span>
                <span className="font-semibold">Advertising</span> — measuring whether our ads work. No personalised ads.
              </span>
            </label>
          </div>
        )}

        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <button type="button" className="btn-primary !px-4 !py-2.5 min-h-[44px] text-sm" onClick={decide(acceptAll)}>
            Accept all
          </button>
          <button type="button" className="btn-outline !px-4 !py-2.5 min-h-[44px] text-sm" onClick={decide(rejectNonEssential)}>
            Reject non-essential
          </button>
          {manage ? (
            <button
              type="button"
              className="btn-outline !px-4 !py-2.5 min-h-[44px] text-sm"
              onClick={decide(() => saveConsent({ analytics, advertising }))}
            >
              Save preferences
            </button>
          ) : (
            <button type="button" className="btn-outline !px-4 !py-2.5 min-h-[44px] text-sm" onClick={() => setManage(true)}>
              Manage preferences
            </button>
          )}
          {reopened && (
            <button type="button" className="min-h-[44px] px-3 text-sm font-semibold text-muted hover:text-ink sm:ml-auto" onClick={close}>
              Close
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
