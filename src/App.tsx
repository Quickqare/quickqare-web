import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Routes, Route, Link } from "react-router-dom";
import { useAuth } from "./contexts/AuthContext";
import Navbar from "./components/Navbar";
import Footer from "./components/Footer";
import LoginModal from "./components/LoginModal";
import RatingModal from "./components/RatingModal";
import { lazyPage, PageSpinner } from "./lib/lazyPage";
import { matchPattern } from "./seo/routes";
import { RouteSeo } from "./seo/Seo";
import ConsentBanner from "./consent/ConsentBanner";
import AnalyticsRouteTracker from "./analytics/AnalyticsRouteTracker";
import client from "./api/client";

// Every page is its own chunk: the first load only downloads the page being visited. The pages that are
// prerendered are preloaded before hydration (see entry-client) so the first render is never a spinner.
export const PAGES = {
  home: lazyPage(() => import("./pages/HomePage")),
  beauty: lazyPage(() => import("./pages/BeautyWomenPreviewPage")),
  category: lazyPage(() => import("./pages/CategoryPage")),
  cart: lazyPage(() => import("./pages/CartPage")),
  bookings: lazyPage(() => import("./pages/MyBookingsPage")),
  booking: lazyPage(() => import("./pages/BookingStatusPage")),
  profile: lazyPage(() => import("./pages/ProfilePage")),
  complaints: lazyPage(() => import("./pages/ComplaintsPage")),
  referral: lazyPage(() => import("./pages/ReferralPage")),
  policy: lazyPage(() => import("./pages/PolicyPage")),
  contact: lazyPage(() => import("./pages/ContactUsPage")),
  deleteAccount: lazyPage(() => import("./pages/DeleteAccountPage")),
  register: lazyPage(() => import("./pages/RegisterProfessionalPage")),
  notFound: lazyPage(() => import("./pages/NotFoundPage")),
};

const PRELOAD: ReadonlyArray<[string, { preload: () => Promise<void> }]> = [
  ["/", PAGES.home], ["/beauty-for-women", PAGES.beauty], ["/category/:slug", PAGES.category], ["/cart", PAGES.cart],
  ["/bookings", PAGES.bookings], ["/bookings/:id", PAGES.booking], ["/profile", PAGES.profile], ["/complaints", PAGES.complaints],
  ["/complaints/new", PAGES.complaints], ["/referral", PAGES.referral], ["/privacy-policy", PAGES.policy], ["/terms", PAGES.policy],
  ["/refund-policy", PAGES.policy], ["/anti-discrimination-policy", PAGES.policy], ["/contact-us", PAGES.contact],
  ["/delete-account", PAGES.deleteAccount], ["/register-professional", PAGES.register],
];

/** Loads the chunk for a URL (before hydration, and by the prerender) so it can render synchronously. */
export function preloadRoute(pathname: string): Promise<void> {
  const hit = PRELOAD.find(([pattern]) => matchPattern(pattern, pathname));
  return (hit ? hit[1] : PAGES.notFound).preload();
}

/** Mounted flag: true only in the browser after hydration, so client-only UI never mismatches the prerendered HTML. */
function useMounted(): boolean {
  const [m, setM] = useState(false);
  useEffect(() => setM(true), []);
  return m;
}

// Gate for authenticated routes. A logged-out visitor who reaches one — e.g.
// via the footer's "My bookings" or "Refer & earn" links — used to be silently
// redirected to home, so the link appeared to do nothing. Instead we open the
// login modal and HOLD them on this route: because we never navigate away, a
// successful login (which sets `user` in context) re-renders straight into the
// page they asked for, with no destination lost.
function RequireAuth({ onLoginClick, children }: { onLoginClick: () => void; children: ReactNode }) {
  const { user, loading } = useAuth();

  useEffect(() => {
    if (!loading && !user) onLoginClick();
  }, [user, loading, onLoginClick]);

  // The session is still being checked: neither the page nor the login prompt yet.
  if (loading) return <PageSpinner />;
  if (user) return <>{children}</>;

  return (
    <div className="max-w-md mx-auto px-4 py-24 text-center">
      <p className="text-5xl mb-4">🔒</p>
      <h1 className="text-xl font-bold text-ink mb-1">Please log in</h1>
      <p className="text-muted text-sm mb-6">Log in with your phone to view this page.</p>
      <button className="btn-primary" onClick={onLoginClick}>Log in</button>
      <div className="mt-4">
        <Link to="/" className="text-sm text-primary hover:underline">Back to home</Link>
      </div>
    </div>
  );
}

function AppInner() {
  const { user } = useAuth();
  const mounted = useMounted();
  const [showLogin, setShowLogin] = useState(false);
  const [pendingRating, setPendingRating] = useState<{ bookingId: string } | null>(null);

  // Check for pending rating on login
  const checkPendingRating = useCallback(async () => {
    if (!user) return;
    try {
      const res = await client.get("/api/ratings/pending");
      const bookingId = res.data?.bookingId ?? res.data?.booking?._id ?? null;
      if (bookingId) setPendingRating({ bookingId });
    } catch { }
  }, [user]);

  useEffect(() => {
    checkPendingRating();
  }, [checkPendingRating]);

  // Stable so RequireAuth's effect doesn't re-fire the modal on every render.
  const openLogin = useCallback(() => setShowLogin(true), []);

  // Screens with personal data are masked from session recording (Microsoft Clarity).
  // `contents` keeps the wrapper out of layout.
  const sensitive = (el: ReactNode) => (
    <div className="contents" data-clarity-mask="true">{el}</div>
  );
  const requireAuth = (el: ReactNode) => sensitive(
    <RequireAuth onLoginClick={openLogin}>{el}</RequireAuth>
  );

  return (
    <>
      {/* Keyboard users can jump past the header. Visible only while focused. */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-ink focus:shadow-lg"
      >
        Skip to main content
      </a>
      <Navbar onLoginClick={() => setShowLogin(true)} />
      <RouteSeo />
      <div className="pt-14 focus-visible:outline-none" id="main-content" tabIndex={-1}>
        <Routes>
          <Route path="/" element={<PAGES.home onLoginClick={() => setShowLogin(true)} />} />
          <Route path="/beauty-for-women" element={<PAGES.beauty onLoginClick={() => setShowLogin(true)} />} />
          <Route path="/category/:catSlug" element={<PAGES.category onLoginClick={() => setShowLogin(true)} />} />
          <Route path="/cart" element={requireAuth(<PAGES.cart />)} />
          <Route path="/bookings" element={requireAuth(<PAGES.bookings />)} />
          <Route path="/bookings/:bookingId" element={requireAuth(<PAGES.booking />)} />
          <Route path="/profile" element={requireAuth(<PAGES.profile />)} />
          <Route path="/complaints" element={requireAuth(<PAGES.complaints />)} />
          <Route path="/complaints/new" element={requireAuth(<PAGES.complaints />)} />
          <Route path="/referral" element={requireAuth(<PAGES.referral />)} />
          <Route path="/privacy-policy" element={<PAGES.policy />} />
          <Route path="/terms" element={<PAGES.policy />} />
          <Route path="/refund-policy" element={<PAGES.policy />} />
          <Route path="/anti-discrimination-policy" element={<PAGES.policy />} />
          <Route path="/contact-us" element={<PAGES.contact />} />
          <Route path="/delete-account" element={sensitive(<PAGES.deleteAccount onLoginClick={openLogin} />)} />
          <Route path="/register-professional" element={sensitive(<PAGES.register />)} />
          {/* Unknown URL: a real "not found" page (the server answers it with HTTP 404), not a redirect to home. */}
          <Route path="*" element={<PAGES.notFound />} />
        </Routes>
      </div>

      {/* Rendered once here (not per-page) so every route gets a footer —
          previously it lived only inline inside HomePage. */}
      <Footer />

      {/* Browser-only UI: rendered after hydration so it can never differ from the prerendered HTML. */}
      {mounted && <AnalyticsRouteTracker />}
      {mounted && <ConsentBanner />}

      {showLogin && <LoginModal onClose={() => { setShowLogin(false); checkPendingRating(); }} />}

      {pendingRating && (
        <RatingModal
          bookingId={pendingRating.bookingId}
          onClose={() => setPendingRating(null)}
        />
      )}
    </>
  );
}

export default function App() {
  return <AppInner />;
}
