import { lazy, Suspense, type ComponentType, type ReactElement } from "react";

// Route-level code splitting that is also safe to prerender and hydrate.
//
// React.lazy alone cannot be server-rendered with renderToString and would make the first client
// render show a Suspense fallback instead of the prerendered page. Here, once a page's chunk has
// been loaded (preload() — awaited by the prerender and by the browser before hydration) the page
// component renders synchronously and no Suspense boundary is ever suspended.

export interface LazyPage<P extends object> {
  (props: P): ReactElement;
  /** Loads the chunk; resolves when the page can render synchronously. */
  preload: () => Promise<void>;
}

export function lazyPage<P extends object>(loader: () => Promise<{ default: ComponentType<P> }>): LazyPage<P> {
  let resolved: ComponentType<P> | null = null;
  let pending: Promise<void> | null = null;
  const preload = (): Promise<void> => {
    if (!pending) {
      pending = loader().then((m) => {
        resolved = m.default;
      }).catch((e) => {
        pending = null; // allow a retry (flaky network) instead of caching the failure
        throw e;
      });
    }
    return pending;
  };
  const Deferred = lazy(() => preload().then(() => ({ default: resolved as ComponentType<P> })));
  const Page = ((props: P) => {
    if (resolved) {
      const C = resolved;
      return <C {...props} />;
    }
    const D = Deferred as unknown as ComponentType<P>;
    return (
      <Suspense fallback={<PageSpinner />}>
        <D {...props} />
      </Suspense>
    );
  }) as LazyPage<P>;
  Page.preload = preload;
  return Page;
}

export function PageSpinner() {
  return (
    <div className="min-h-[60vh] flex items-center justify-center" role="status" aria-label="Loading">
      <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
    </div>
  );
}
