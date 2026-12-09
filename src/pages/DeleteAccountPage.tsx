import { Link } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { useAppConfig } from "../hooks/useAppConfig";

// Public page whose URL is given to Google Play ("Delete account URL" in the
// Data safety form). It must stay reachable without logging in, and what it says
// is erased/kept must match deleteAccount() in the backend's user.controller.js.
export default function DeleteAccountPage({ onLoginClick }: { onLoginClick: () => void }) {
  const { user } = useAuth();
  const { contactInfo } = useAppConfig();

  return (
    <div className="max-w-3xl mx-auto px-4 py-12">
      <nav className="text-sm text-muted mb-8">
        <Link to="/" className="hover:text-primary transition-colors">QuickQare</Link>
        <span className="mx-2">›</span>
        <span className="text-ink">Delete Account</span>
      </nav>

      <div className="mb-8">
        <h1 className="text-3xl font-bold text-ink mb-2">Delete your QuickQare account</h1>
        <p className="text-muted text-sm">
          You can permanently delete your QuickQare account and personal data from the app or from this website.
        </p>
      </div>

      <div className="card p-6 md:p-8 mb-4">
        <h2 className="font-semibold text-ink mb-3">Delete it on this website</h2>
        <ol className="list-decimal pl-5 space-y-1.5 text-sm text-ink mb-5">
          <li>Log in with the phone number registered on your account.</li>
          <li>Open your Profile page.</li>
          <li>Tap <strong>Delete my account</strong> at the bottom, then confirm.</li>
        </ol>
        {user ? (
          <Link to="/profile" className="btn-primary inline-block">Go to my profile</Link>
        ) : (
          <button className="btn-primary" onClick={onLoginClick}>Log in to delete my account</button>
        )}
      </div>

      <div className="card p-6 md:p-8 mb-4">
        <h2 className="font-semibold text-ink mb-3">Delete it in the QuickQare app</h2>
        <ol className="list-decimal pl-5 space-y-1.5 text-sm text-ink">
          <li>Open the QuickQare app and log in.</li>
          <li>Go to <strong>Profile</strong>.</li>
          <li>Tap <strong>Delete Account</strong> and confirm.</li>
        </ol>
      </div>

      <div className="card p-6 md:p-8 mb-4">
        <h2 className="font-semibold text-ink mb-3">Can't log in?</h2>
        <p className="text-sm text-ink">
          Ask us to delete your account and tell us the phone number registered on it. We may contact you on
          that number to confirm it is yours.
        </p>
        <div className="mt-3 text-sm space-y-1">
          {contactInfo.email && (
            <p>
              Email:{" "}
              <a
                className="text-primary hover:underline font-medium"
                href={`mailto:${contactInfo.email}?subject=${encodeURIComponent("Delete my QuickQare account")}`}
              >
                {contactInfo.email}
              </a>
            </p>
          )}
          {contactInfo.phone && (
            <p>
              Phone:{" "}
              <a className="text-primary hover:underline font-medium" href={`tel:${contactInfo.phone}`}>
                {contactInfo.phone}
              </a>
            </p>
          )}
          <p>
            <Link to="/contact-us" className="text-primary hover:underline">Contact us</Link>
          </p>
        </div>
      </div>

      <div className="card p-6 md:p-8">
        <h2 className="font-semibold text-ink mb-3">What happens to your data</h2>
        <p className="text-sm font-medium text-ink mb-1">Deleted immediately</p>
        <ul className="list-disc pl-5 space-y-1 text-sm text-muted mb-4">
          <li>Your name, phone number, email address and gender, including earlier versions you edited</li>
          <li>Your saved addresses</li>
          <li>Your notification token and referral code</li>
        </ul>
        <p className="text-sm font-medium text-ink mb-1">Kept for up to 7 years, as required for legal, tax and dispute purposes</p>
        <ul className="list-disc pl-5 space-y-1 text-sm text-muted mb-4">
          <li>Booking, payment and refund records, including the service address and any contact person given for a booking</li>
          <li>Complaint records</li>
        </ul>
        <p className="text-sm text-muted">
          An account can't be deleted while it has an active or upcoming booking or an open complaint. Complete or
          cancel the booking, or wait for the complaint to be resolved, and then try again. Deletion is permanent.
        </p>
      </div>
    </div>
  );
}
