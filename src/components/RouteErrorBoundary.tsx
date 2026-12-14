import React, { useEffect, useSyncExternalStore } from 'react';
import { reloadIfNewerVersion } from '../lib/deployFreshness';
import { isAppUpdateAvailable, performAppUpdate, subscribeAppUpdate } from '../lib/appUpdate';
import { setUpdateBannerSuppressed } from '../lib/updateBannerGate';
import { Link, useLocation } from 'react-router-dom';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';

// Root cause this component addresses: previously the ONLY error boundary in the app lived at
// the very top (src/components/ErrorBoundary.tsx, mounted in socialMain.tsx above <BrowserRouter>).
// That means an exception thrown by ANY single page/component — a null-property access on
// unexpected data, a stale lazy-loaded chunk after a redeploy, a third-party library edge case —
// unmounted the ENTIRE app (nav bar included) down to one black "Something went wrong" screen,
// recoverable only via a full page reload. Other platforms don't do this: a broken widget fails
// in place while navigation and the rest of the page keep working.
//
// This boundary is mounted PER ROUTE (see App.tsx, wrapping the <Suspense> that holds the
// <Routes>), inside <Layout>, so: (1) the nav bar / shell always survives a page-level crash,
// (2) navigating to a different, healthy page recovers automatically — no reload needed — because
// the wrapper below remounts this boundary (via `key={location.pathname}`) on every route change,
// and (3) the outer root ErrorBoundary in socialMain.tsx remains as the last-resort catcher for errors
// above the router (e.g. a context provider itself crashing).
type RouteErrorBoundaryProps = {
  children: React.ReactNode;
  t: (key: string) => string;
  resetKey: string;
  updateAvailable: boolean;
};

class RouteErrorBoundaryImpl extends React.Component<
  RouteErrorBoundaryProps,
  { error: Error | null; updating: boolean }
> {
  constructor(props: RouteErrorBoundaryProps) {
    super(props);
    this.state = { error: null, updating: false };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: any, errorInfo: any) {
    // Same visibility the root boundary has today (no error-reporting backend exists in this
    // app yet) — kept here rather than silently swallowed, so the real cause is at least
    // visible in devtools instead of only "Something went wrong" with nothing to go on.
    console.error('Page-level error caught by RouteErrorBoundary:', error, errorInfo);
    // A page that failed because this tab outlived a deploy is fixed by loading the new
    // version, which this does when — and only when — one is actually deployed.
    void reloadIfNewerVersion().catch(() => false);
    setUpdateBannerSuppressed(true);
  }

  componentDidUpdate(previousProps: RouteErrorBoundaryProps) {
    if (this.state.error && previousProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null, updating: false });
      setUpdateBannerSuppressed(false);
    }
  }

  componentWillUnmount() {
    setUpdateBannerSuppressed(false);
  }

  handleRetry = () => {
    this.setState({ error: null, updating: false });
    setUpdateBannerSuppressed(false);
  };

  handleUpdate = () => {
    if (this.state.updating) return;
    this.setState({ updating: true });
    void performAppUpdate().catch(() => {
      this.setState({ updating: false });
    });
  };

  render() {
    const { error, updating } = this.state;
    if (error) {
      const { t, updateAvailable } = this.props;
      return (
        <div
          className="min-h-[50vh] flex items-center justify-center p-6 text-center"
          role="alert"
          data-error-boundary="route"
        >
          <div className="max-w-sm">
            <div className="w-12 h-12 rounded-sm bg-accent/10 border border-accent/20 flex items-center justify-center mx-auto mb-4 text-accent">
              <AlertTriangle size={22} />
            </div>
            <h2 className="text-base font-semibold text-foreground mb-2">
              {t('somethingWentWrong') || 'Something went wrong.'}
            </h2>
            <div className="flex flex-wrap items-center justify-center gap-3 mt-5">
              {updateAvailable && (
                <button
                  type="button"
                  onClick={this.handleUpdate}
                  disabled={updating}
                  aria-busy={updating}
                  data-testid="route-error-update"
                  className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-[var(--ui-radius,12px)] bg-accent px-4 text-xs font-black text-black hover:bg-accent-hover transition-colors disabled:opacity-60"
                >
                  <RefreshCw size={14} className={updating ? 'animate-spin' : undefined} aria-hidden="true" />
                  {updating
                    ? (t('updatingNow') || 'A atualizar…')
                    : (t('updateNow') || t('appUpdateAction') || 'Atualizar')}
                </button>
              )}
              <button
                type="button"
                onClick={this.handleRetry}
                className={
                  updateAvailable
                    ? 'inline-flex min-h-10 items-center justify-center rounded-[var(--ui-radius,12px)] bg-surface-2 border border-border px-4 text-xs font-semibold text-foreground hover:bg-border transition-colors'
                    : 'inline-flex min-h-10 items-center justify-center rounded-[var(--ui-radius,12px)] bg-accent px-4 text-xs font-black text-black hover:bg-accent-hover transition-colors'
                }
              >
                {t('tryAgain') || 'Try Again'}
              </button>
              <Link
                to="/"
                onClick={this.handleRetry}
                className="inline-flex min-h-10 items-center justify-center rounded-[var(--ui-radius,12px)] bg-surface-2 border border-border px-4 text-xs font-semibold text-foreground hover:bg-border transition-colors"
              >
                {t('backToHome') || 'Back to Home'}
              </Link>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export function RouteErrorBoundary({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const { t } = useLanguage();
  const updateAvailable = useSyncExternalStore(
    subscribeAppUpdate,
    isAppUpdateAvailable,
    isAppUpdateAvailable,
  );

  // Remounting on pathname change is what makes "navigate to another page" a valid recovery
  // path after a crash, without requiring a full window reload.
  useEffect(() => {
    return () => setUpdateBannerSuppressed(false);
  }, [location.pathname, location.search, location.hash]);

  return (
    <RouteErrorBoundaryImpl
      t={t}
      updateAvailable={updateAvailable}
      resetKey={`${location.pathname}${location.search}${location.hash}`}
    >
      {children}
    </RouteErrorBoundaryImpl>
  );
}
