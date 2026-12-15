import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useConsent } from "../consent/useConsent";
import { isAnalyticsEnabled } from "./config";
import { resetPageViewDedupe, trackPageView } from "./track";

/**
 * One page_view_spa per route change (initial load included). Re-sends the
 * current page when analytics consent is granted mid-session, because the
 * earlier view was (correctly) dropped while consent was absent.
 */
export default function AnalyticsRouteTracker() {
  const { pathname } = useLocation();
  const analytics = useConsent()?.analytics === true;

  useEffect(() => {
    if (!isAnalyticsEnabled()) return;
    if (!analytics) {
      resetPageViewDedupe();
      return;
    }
    trackPageView(pathname, document.title);
  }, [pathname, analytics]);

  return null;
}
