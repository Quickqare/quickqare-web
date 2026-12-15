import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { useConsent } from "../consent/useConsent";
import { isAnalyticsEnabled } from "./config";
import { trackPageView } from "./track";
import { consumePendingReload, pageReloader } from "./vendors";

/**
 * One page_view_spa per route change (initial load, back and forward included).
 *
 * trackPageView runs on every route whether or not consent exists: it keeps the
 * referrer chain right and only SENDS when analytics is granted. When consent is
 * granted mid-session this effect re-runs (analytics flipped) and the current page is
 * sent once — GTM does not queue tags that consent blocked, so this is the only
 * catch-up, and the dedupe in trackPageView stops it from ever doubling up.
 */
export default function AnalyticsRouteTracker() {
  const { pathname } = useLocation();
  const analytics = useConsent()?.analytics === true;
  const lastPath = useRef<string | null>(null);

  useEffect(() => {
    if (!isAnalyticsEnabled()) return;
    const navigated = lastPath.current !== null && lastPath.current !== pathname;
    lastPath.current = pathname;
    // Analytics was withdrawn in another tab: finish the tear-down at the next navigation.
    if (navigated && consumePendingReload()) {
      pageReloader.reload();
      return;
    }
    trackPageView(pathname, document.title);
  }, [pathname, analytics]);

  return null;
}
