// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { analyticsConsent, analyticsConsentGranted, setAnalyticsConsent } from './cookieConsent';

describe('analytics cookie consent', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('starts undecided and loads nothing until the visitor answers', () => {
    expect(analyticsConsent()).toBeNull();
    expect(analyticsConsentGranted()).toBe(false);
  });

  it('stores grant and refusal on this device', () => {
    setAnalyticsConsent('granted');
    expect(analyticsConsentGranted()).toBe(true);
    setAnalyticsConsent('denied');
    expect(analyticsConsent()).toBe('denied');
    expect(analyticsConsentGranted()).toBe(false);
  });
});
