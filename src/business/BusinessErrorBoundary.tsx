import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reloadWithoutBootSplash } from '../lib/bootSplashSession';
import { BusinessLogo } from './Brand';
// The module-level `t`, not the hook: this is a class component that only renders after a crash.
import { t } from './i18n/runtime';

/** Last-resort fallback for HIMMIH Business, styled with the Business tokens only. */
export class BusinessErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('HIMMIH Business error:', error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="biz-root flex flex-col items-center justify-center gap-6 px-4 text-center">
        <BusinessLogo />
        <div className="biz-card w-full max-w-md p-6">
          <h1 className="text-lg font-bold text-biz-text">{t('error.title')}</h1>
          <p className="mt-2 text-sm text-biz-muted">{t('error.body')}</p>
          <button type="button" className="biz-btn-primary mt-5" onClick={() => reloadWithoutBootSplash()}>{t('error.reload')}</button>
        </div>
      </div>
    );
  }
}
