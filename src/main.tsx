import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import Root from "./Root";
import { preloadRoute } from "./App";
import { initConsent } from "./consent/consent";
import { initAnalytics } from "./analytics/vendors";
import { seedCatalog } from "./lib/catalog";
import { seedAppConfig } from "./hooks/useAppConfig";
import { readEmbeddedData, seedPolicy, setSnapshotTime } from "./data/publicData";
import "./index.css";

// Consent defaults (all denied) must be in the data layer before anything can load a tag.
initConsent();
initAnalytics();

// Build-time data carried by the prerendered page: seed the stores BEFORE the first render so the
// browser renders exactly what the server did.
const embedded = readEmbeddedData();
if (embedded) {
  if (embedded.services) seedCatalog(embedded.services, embedded.scope ?? "all");
  if (embedded.appConfig) seedAppConfig(embedded.appConfig);
  if (embedded.policy) seedPolicy(embedded.policy.type, embedded.policy.value);
  setSnapshotTime(embedded.generatedAt);
}

const container = document.getElementById("root")!;
const tree = (
  <React.StrictMode>
    <BrowserRouter>
      <Root />
    </BrowserRouter>
  </React.StrictMode>
);

// Load this URL's page chunk first so hydration never starts on a Suspense fallback.
preloadRoute(window.location.pathname)
  .catch(() => {})
  .then(() => {
    if (container.hasAttribute("data-prerendered")) ReactDOM.hydrateRoot(container, tree);
    else ReactDOM.createRoot(container).render(tree);
  });
