/** @vitest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AdsApp } from '../AdsApp';
import { setActiveAdsLanguage } from '../i18n/runtime';
import en from '../i18n/en';

/**
 * Signed-out Ads landing must mount without throwing into AdsErrorBoundary.
 * Regression for ads.immitrip.com blanking after the N'djili cinema landing.
 */
describe('Ads signed-out landing', () => {
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;

  beforeAll(async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    setActiveAdsLanguage('en', en);
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      matches: false,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
      onchange: null,
    })));
    vi.stubGlobal('IntersectionObserver', class {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() { return []; }
      root = null;
      rootMargin = '';
      thresholds = [];
    });
    Object.defineProperty(HTMLMediaElement.prototype, 'play', {
      configurable: true,
      value: vi.fn(async () => undefined),
    });
    Object.defineProperty(HTMLMediaElement.prototype, 'pause', {
      configurable: true,
      value: vi.fn(),
    });
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/ads/session')) {
        return Response.json({ authenticated: false });
      }
      return Response.json({ data: null });
    }));
  });

  afterEach(() => {
    act(() => root?.unmount());
    container?.remove();
    root = null;
    container = null;
  });

  it('renders the cinema landing instead of the error boundary', async () => {
    const adsErrors: string[] = [];
    const prev = console.error;
    console.error = (...args: unknown[]) => {
      const text = args.map((a) => (a instanceof Error ? a.stack ?? a.message : String(a))).join(' | ');
      if (text.includes('HIMMIH Ads error') || text.includes('Error:')) adsErrors.push(text);
      prev(...args);
    };
    try {
      container = document.createElement('div');
      document.body.appendChild(container);
      root = createRoot(container);
      await act(async () => {
        root!.render(createElement(MemoryRouter, { initialEntries: ['/'] }, createElement(AdsApp)));
      });
      await vi.waitFor(() => {
        const landing = container!.querySelector('[data-testid="ads-landing"]');
        const crashed = /Something went wrong|Algo correu mal/.test(container!.textContent ?? '');
        expect(landing !== null || crashed).toBe(true);
      }, { timeout: 5000 });
      if (/Something went wrong|Algo correu mal/.test(container!.textContent ?? '')) {
        expect.fail(`AdsErrorBoundary shown. console: ${adsErrors.join('\\n')}`);
      }
      expect(container!.querySelector('[data-testid="ads-landing"]')).not.toBeNull();
    } finally {
      console.error = prev;
    }
  });
});
