import React from 'react';
import { reloadWithoutBootSplash } from '../lib/bootSplashSession';
import { DEPLOY_UPDATE_FLAG } from '../lib/chunkRecovery';
import { reloadIfNewerVersion, isDeployUpdateAvailable } from '../lib/deployFreshness';
import { setUpdateBannerSuppressed } from '../lib/updateBannerGate';
import { resolveInitialLanguage } from '../lib/i18n/language';
import { getLoadedLocale, loadLocale } from '../lib/i18n/loadLocale';

/** Inline mark — never import lucide here: a chunk-load crash must still paint this screen. */
function RootErrorIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true" className="text-accent">
      <path
        d="M12 3.5 2.5 20h19L12 3.5Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path d="M12 10v4.5" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      <circle cx="12" cy="17.25" r="1" fill="currentColor" />
    </svg>
  );
}

type State = {
  hasError: boolean;
  /**
   * An error was caught and it is not yet known whether it is the app that is broken or
   * merely this copy of it that is old. Nothing is shown while that is being found out:
   * if a newer version is deployed the page is about to reload onto it, and flashing an
   * error screen first is exactly the experience this exists to remove.
   */
  checking: boolean;
  updating: boolean;
};

/**
 * Root last-resort catcher (socialMain / console). Class component — no hooks — so copy
 * comes from the locale already loaded before first paint (`getLoadedLocale`), with
 * English fallbacks only when the dictionary is missing.
 *
 * Must NOT import `serviceWorker` / `appUpdate` (even dynamically — the security gate
 * follows `import()`): this module is shared with the staff console.
 */
function rootErrorCopy(): { title: string; reload: string; update: string; updating: string } {
  const language = resolveInitialLanguage();
  const dict = getLoadedLocale(language) ?? getLoadedLocale('en');
  return {
    title: dict?.somethingWentWrong || 'Something went wrong.',
    reload: dict?.reloadPage || 'Reload Page',
    update: dict?.updateNow || dict?.appUpdateAction || 'Atualizar',
    updating: dict?.updatingNow || 'A atualizar…',
  };
}

function clearDeployUpdateFlag(): void {
  try {
    sessionStorage.removeItem(DEPLOY_UPDATE_FLAG);
  } catch {
    /* ignore */
  }
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  private unmounted = false;

  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, checking: false, updating: false };
  }

  static getDerivedStateFromError(): State {
    return { hasError: true, checking: true, updating: false };
  }

  componentDidCatch(error: any, errorInfo: any) {
    console.error('Uncaught error:', error, errorInfo);
    setUpdateBannerSuppressed(true);
    // The most common cause of a crash that reaches this far is not a bug: it is a tab that
    // outlived a deploy and asked for code that is no longer served. If a newer version is
    // out, mark the update pill / enable Atualizar; only when there is none is this a real
    // error to show with a plain reload.
    void reloadIfNewerVersion()
      .catch(() => false)
      .then(() => {
        if (!this.unmounted) this.setState({ checking: false });
      });
    // Dictionary is usually already warm (socialMain loads it before first paint). If not,
    // fetch it without blocking the screen — then re-render with translated copy.
    void loadLocale(resolveInitialLanguage())
      .then(() => {
        if (!this.unmounted && this.state.hasError && !this.state.checking) this.forceUpdate();
      })
      .catch(() => { /* English fallbacks in rootErrorCopy */ });
  }

  componentWillUnmount() {
    this.unmounted = true;
    setUpdateBannerSuppressed(false);
  }

  handleUpdate = () => {
    if (this.state.updating) return;
    this.setState({ updating: true });
    // Console-safe path: clear the deploy flag and splash-suppressed reload.
    // Full SW skipWaiting + owned-cache wipe lives on the public banner / RouteErrorBoundary
    // (`performAppUpdate`) — those modules must not reach this shared catcher.
    clearDeployUpdateFlag();
    reloadWithoutBootSplash();
  };

  render() {
    if (this.state.hasError) {
      if (this.state.checking) {
        return <div className="min-h-screen bg-background" aria-busy="true" />;
      }
      const { title, reload, update, updating } = rootErrorCopy();
      // Deploy freshness only (no SW import): reloadIfNewerVersion marks this when a
      // newer Pages tip exists — the common stale-chunk crash path.
      const canUpdate = isDeployUpdateAvailable();
      return (
        <div
          className="min-h-screen bg-background flex items-center justify-center p-6"
          role="alert"
          data-error-boundary="root"
        >
          {/* Same empty-state language as the rest of the platform (`UiEmptyState` / surface.css). */}
          <section className="ui-card ui-card--flush ui-empty max-w-sm w-full">
            <div className="ui-empty-icon" aria-hidden="true">
              <RootErrorIcon />
            </div>
            <h1 className="ui-empty-title">{title}</h1>
            <div className="ui-empty-action flex flex-col gap-3">
              {canUpdate ? (
                <button
                  type="button"
                  onClick={this.handleUpdate}
                  disabled={this.state.updating}
                  aria-busy={this.state.updating}
                  data-testid="root-error-update"
                  className="inline-flex min-h-11 w-full items-center justify-center rounded-[var(--ui-radius,12px)] bg-accent px-5 text-sm font-black text-black hover:bg-accent-hover transition-colors disabled:opacity-60"
                >
                  {this.state.updating ? updating : update}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => reloadWithoutBootSplash()}
                  className="inline-flex min-h-11 w-full items-center justify-center rounded-[var(--ui-radius,12px)] bg-accent px-5 text-sm font-black text-black hover:bg-accent-hover transition-colors"
                >
                  {reload}
                </button>
              )}
            </div>
          </section>
        </div>
      );
    }

    return this.props.children;
  }
}
