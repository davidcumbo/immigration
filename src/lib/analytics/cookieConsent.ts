/**
 * Analytics cookie consent, kept on this device.
 *
 * European ePrivacy rules require prior consent before non-essential cookies. Google
 * Analytics sets `_ga` cookies, so nothing from GA4 loads until this preference is
 * `granted`. The preference itself is essential storage: it records the choice the
 * visitor already made, and does not identify them.
 */

export const ANALYTICS_CONSENT_KEY = 'himmih:analytics-consent:v1';

export type AnalyticsConsent = 'granted' | 'denied';

const listeners = new Set<() => void>();

function readStored(): AnalyticsConsent | null {
  try {
    const value = window.localStorage.getItem(ANALYTICS_CONSENT_KEY);
    return value === 'granted' || value === 'denied' ? value : null;
  } catch {
    // Private mode or a blocked store: treat as undecided and do not load Analytics.
    return null;
  }
}

/** The stored choice, or null when the visitor has not answered yet. */
export function analyticsConsent(): AnalyticsConsent | null {
  if (typeof window === 'undefined') return null;
  return readStored();
}

/** True only after an explicit accept. */
export function analyticsConsentGranted(): boolean {
  return analyticsConsent() === 'granted';
}

/** Persist the choice and notify every open banner / settings switch. */
export function setAnalyticsConsent(next: AnalyticsConsent): void {
  try {
    window.localStorage.setItem(ANALYTICS_CONSENT_KEY, next);
  } catch {
    // If the store refuses, keep the in-memory decision for this page only.
  }
  for (const listener of listeners) listener();
}

/** Subscribe to consent changes. Returns the unsubscribe function. */
export function subscribeAnalyticsConsent(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
