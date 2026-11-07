import React from 'react';
import { reloadIfNewerVersion } from '../lib/deployFreshness';

type State = {
  hasError: boolean;
  /**
   * An error was caught and it is not yet known whether it is the app that is broken or
   * merely this copy of it that is old. Nothing is shown while that is being found out:
   * if a newer version is deployed the page is about to reload onto it, and flashing an
   * error screen first is exactly the experience this exists to remove.
   */
  checking: boolean;
};

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  private unmounted = false;

  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, checking: false };
  }

  static getDerivedStateFromError(): State {
    return { hasError: true, checking: true };
  }

  componentDidCatch(error: any, errorInfo: any) {
    console.error('Uncaught error:', error, errorInfo);
    // The most common cause of a crash that reaches this far is not a bug: it is a tab that
    // outlived a deploy and asked for code that is no longer served. If a newer version is
    // out, reload onto it; only when there is none (or the reload budget is spent, which
    // means reloading is not helping) is this a real error to show.
    void reloadIfNewerVersion()
      .catch(() => false)
      .then((reloading) => {
        if (!reloading && !this.unmounted) this.setState({ checking: false });
      });
  }

  componentWillUnmount() {
    this.unmounted = true;
  }

  render() {
    if (this.state.hasError) {
      if (this.state.checking) {
        return <div className="min-h-screen bg-background" aria-busy="true" />;
      }
      return (
        <div className="min-h-screen bg-background flex items-center justify-center p-6 text-center">
          <div>
            {/* Class component — no hooks available, and this renders when the app has
                already crashed, so it deliberately stays in English. */}
            <h1 className="text-2xl font-bold text-foreground mb-4">Something went wrong.</h1>
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-cta text-cta-foreground rounded-md hover:bg-cta-hover transition-colors"
            >
              Reload Page
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
