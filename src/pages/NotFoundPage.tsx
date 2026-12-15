import { Link } from "react-router-dom";

// Shown for any URL the site does not have. The server answers these with HTTP 404 (see
// deploy/nginx.web.conf.example); inside the app the page is noindex (see seo/pages.ts).
export default function NotFoundPage() {
  return (
    <main className="max-w-md mx-auto px-4 py-24 text-center">
      <p className="text-5xl mb-4" aria-hidden="true">🧭</p>
      <h1 className="text-xl font-bold text-ink mb-1">Page not found</h1>
      <p className="text-muted text-sm mb-6">The page you are looking for does not exist or has moved.</p>
      <Link to="/" className="btn-primary inline-block px-6">Back to home</Link>
      <ul className="mt-6 flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm">
        <li><Link to="/beauty-for-women" className="text-primary hover:underline">Beauty for women</Link></li>
        <li><Link to="/contact-us" className="text-primary hover:underline">Contact us</Link></li>
      </ul>
    </main>
  );
}
