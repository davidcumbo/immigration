/**
 * Google Analytics 4 loader and event helpers.
 *
 * Best practices applied here:
 * - The gtag.js script is injected from this module, never from index.html, so the
 *   strict CSP (no inline script) stays intact and the tag cannot load twice.
 * - Nothing is requested from Google until analytics consent is granted.
 * - Consent Mode v2 defaults deny ads signals; only analytics_storage is granted.
 * - send_page_view is false: the SPA router sends page_view on every client navigation.
 * - Google signals and ads personalisation stay off.
 *
 * Custom events go through trackEvent(); page views through trackPageView().
 */

import { analyticsConsentGranted, subscribeAnalyticsConsent } from './cookieConsent';
import { ga4MeasurementId, isGa4MeasurementId } from './ga4Config';

const SCRIPT_ID = 'himmih-ga4';

type GtagFn = (...args: unknown[]) => void;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: GtagFn;
  }
}

let loadPromise: Promise<boolean> | null = null;
let configuredId: string | null = null;
let lastPagePath: string | null = null;
let consentWatchStarted = false;

/** Official gtag shim: the Arguments object, not a rest array, is what gtag.js reads. */
function gtagShim(): void {
  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() {
    // eslint-disable-next-line prefer-rest-params -- gtag.js requires the Arguments object
    window.dataLayer!.push(arguments);
  };
}

function gtag(...args: unknown[]): void {
  if (typeof window.gtag === 'function') window.gtag(...args);
}

function disableFlag(id: string): string {
  return `ga-disable-${id}`;
}

function setGaDisabled(id: string, disabled: boolean): void {
  (window as unknown as Record<string, unknown>)[disableFlag(id)] = disabled;
}

/** Drop the first-party GA cookies this origin can see, after consent is withdrawn. */
function clearGaCookies(): void {
  if (typeof document === 'undefined') return;
  const names = document.cookie.split(';').map((part) => part.split('=')[0]?.trim()).filter(Boolean);
  for (const name of names) {
    if (name === '_ga' || name === '_gid' || name.startsWith('_ga_')) {
      document.cookie = `${name}=; Max-Age=0; path=/; SameSite=Lax`;
    }
  }
}

function applyConsentGranted(): void {
  gtag('consent', 'update', {
    analytics_storage: 'granted',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
  });
}

function applyConsentDenied(id: string): void {
  gtag('consent', 'update', {
    analytics_storage: 'denied',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
  });
  setGaDisabled(id, true);
  clearGaCookies();
  lastPagePath = null;
}

/**
 * Load gtag.js once, after consent. A second call reuses the same promise and the
 * existing script tag, so React Strict Mode cannot inject two copies.
 */
export function loadGa4(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return Promise.resolve(false);
  if (!analyticsConsentGranted()) return Promise.resolve(false);
  const id = ga4MeasurementId();
  if (!isGa4MeasurementId(id)) return Promise.resolve(false);

  startConsentWatch();

  if (loadPromise) {
    // A later grant after withdrawal must lift the disable flag the previous deny set.
    setGaDisabled(id, false);
    return loadPromise;
  }

  loadPromise = new Promise((resolve) => {
    const existing = document.getElementById(SCRIPT_ID);
    if (existing) {
      configuredId = id;
      setGaDisabled(id, false);
      applyConsentGranted();
      resolve(true);
      return;
    }

    if (typeof window.gtag !== 'function') gtagShim();
    // Consent Mode: deny everything until the visitor has accepted analytics.
    gtag('consent', 'default', {
      analytics_storage: 'denied',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      wait_for_update: 500,
    });
    applyConsentGranted();
    setGaDisabled(id, false);

    const script = document.createElement('script');
    script.id = SCRIPT_ID;
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
    script.onload = () => {
      gtag('js', new Date());
      gtag('config', id, {
        send_page_view: false,
        anonymize_ip: true,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
      });
      configuredId = id;
      resolve(true);
    };
    script.onerror = () => {
      loadPromise = null;
      resolve(false);
    };
    document.head.appendChild(script);
  });

  return loadPromise;
}

function startConsentWatch(): void {
  if (consentWatchStarted || typeof window === 'undefined') return;
  consentWatchStarted = true;
  subscribeAnalyticsConsent(() => {
    const id = configuredId ?? ga4MeasurementId();
    if (analyticsConsentGranted()) {
      setGaDisabled(id, false);
      void loadGa4().then((ok) => {
        if (ok) applyConsentGranted();
      });
      return;
    }
    if (configuredId) applyConsentDenied(configuredId);
  });
}

/**
 * Record a page view for the current SPA location. Duplicate paths in a row are
 * ignored so Strict Mode and layout effects cannot double-count.
 */
export async function trackPageView(path: string, title?: string): Promise<void> {
  const ready = await loadGa4();
  if (!ready || !analyticsConsentGranted()) return;
  const pagePath = path || '/';
  if (lastPagePath === pagePath) return;
  lastPagePath = pagePath;
  gtag('event', 'page_view', {
    page_path: pagePath,
    page_title: title ?? (typeof document !== 'undefined' ? document.title : ''),
    page_location: typeof window !== 'undefined' ? window.location.href : pagePath,
  });
}

const EVENT_NAME = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/;

/**
 * Send a custom GA4 event. Names follow GA4 rules (letter first, then letters,
 * digits or underscore, max 40). Does nothing without consent or a loaded tag.
 */
export async function trackEvent(
  name: string,
  params?: Record<string, string | number | boolean>,
): Promise<void> {
  if (!EVENT_NAME.test(name)) return;
  const ready = await loadGa4();
  if (!ready || !analyticsConsentGranted()) return;
  gtag('event', name, params ?? {});
}

/** Test-only: forget the in-memory loader so a case can start from a clean document. */
export function resetGa4ForTests(): void {
  loadPromise = null;
  configuredId = null;
  lastPagePath = null;
  consentWatchStarted = false;
}
