// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ANALYTICS_CONSENT_KEY, setAnalyticsConsent } from './cookieConsent';
import { GA4_MEASUREMENT_ID, ga4MeasurementId, isGa4MeasurementId } from './ga4Config';
import { loadGa4, resetGa4ForTests, trackEvent, trackPageView } from './ga4';

describe('GA4 configuration', () => {
  it('keeps the measurement ID in one place', () => {
    expect(GA4_MEASUREMENT_ID).toBe('G-XXXXXXXXXX');
    expect(isGa4MeasurementId(ga4MeasurementId())).toBe(true);
  });
});

describe('GA4 loader', () => {
  beforeEach(() => {
    resetGa4ForTests();
    window.localStorage.clear();
    document.head.innerHTML = '';
    document.cookie.split(';').forEach((part) => {
      const name = part.split('=')[0]?.trim();
      if (name) document.cookie = `${name}=; Max-Age=0; path=/`;
    });
    delete window.gtag;
    delete window.dataLayer;
  });

  afterEach(() => {
    resetGa4ForTests();
    vi.restoreAllMocks();
  });

  it('does not inject gtag.js before analytics consent', async () => {
    await expect(loadGa4()).resolves.toBe(false);
    expect(document.getElementById('himmih-ga4')).toBeNull();
  });

  it('loads the tag once after consent and sends page views and custom events', async () => {
    setAnalyticsConsent('granted');
    const first = loadGa4();
    const second = loadGa4();
    const script = document.getElementById('himmih-ga4') as HTMLScriptElement | null;
    expect(script).not.toBeNull();
    expect(script?.src).toContain('https://www.googletagmanager.com/gtag/js?id=');
    expect(document.querySelectorAll('#himmih-ga4')).toHaveLength(1);
    script!.dispatchEvent(new Event('load'));
    await expect(first).resolves.toBe(true);
    await expect(second).resolves.toBe(true);

    const pushed: unknown[] = [];
    window.gtag = (...args: unknown[]) => { pushed.push(args); };

    await trackPageView('/jobs', 'Jobs');
    await trackPageView('/jobs', 'Jobs');
    await trackEvent('select_job', { job_id: 'abc' });
    await trackEvent('bad name');

    expect(pushed.filter((entry) => Array.isArray(entry) && entry[0] === 'event')).toEqual([
      ['event', 'page_view', expect.objectContaining({ page_path: '/jobs', page_title: 'Jobs' })],
      ['event', 'select_job', { job_id: 'abc' }],
    ]);
  });

  it('does not send events after consent is withdrawn', async () => {
    setAnalyticsConsent('granted');
    const loading = loadGa4();
    (document.getElementById('himmih-ga4') as HTMLScriptElement).dispatchEvent(new Event('load'));
    await loading;
    const pushed: unknown[] = [];
    window.gtag = (...args: unknown[]) => { pushed.push(args); };
    setAnalyticsConsent('denied');
    await trackPageView('/about', 'About');
    expect(pushed.filter((entry) => Array.isArray(entry) && entry[0] === 'event')).toEqual([]);
    expect(window.localStorage.getItem(ANALYTICS_CONSENT_KEY)).toBe('denied');
  });
});
