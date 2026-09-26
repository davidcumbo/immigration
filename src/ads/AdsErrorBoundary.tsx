import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AdsLogo } from './Brand';

/**
 * Last-resort fallback for Ads Manager, styled with the Ads tokens (HIMMIH's social
 * ErrorBoundary depends on social CSS that is never loaded on ads.immitrip.com).
 */
export class AdsErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('HIMMIH Ads error:', error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="ads-root flex flex-col items-center justify-center gap-6 px-4 text-center">
        <AdsLogo />
        <div className="ads-card w-full max-w-md p-6">
          <h1 className="text-lg font-bold text-ads-text">Something went wrong.</h1>
          <p className="mt-2 text-sm text-ads-muted">Your campaigns and balance are safe. Reload to continue.</p>
          <button type="button" className="ads-btn-primary mt-5" onClick={() => window.location.reload()}>Reload</button>
        </div>
      </div>
    );
  }
}
