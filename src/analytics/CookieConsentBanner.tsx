import { useEffect, useState } from 'react';
import { siteUrl } from '../lib/platform';
import { safeExternalHref } from '../lib/safeUrl';
import {
  analyticsConsent,
  setAnalyticsConsent,
  subscribeAnalyticsConsent,
} from '../lib/analytics/cookieConsent';
import { cookieConsentCopy, storedUiLanguage } from '../lib/analytics/cookieConsentCopy';
import { loadGa4, trackPageView } from '../lib/analytics/ga4';
import './analytics.css';

/**
 * Asks before Google Analytics loads. Shown until the visitor accepts or rejects.
 * The same banner is mounted on HIMMIH, Ads and Business.
 */
export function CookieConsentBanner() {
  const [choice, setChoice] = useState(() => analyticsConsent());
  const [language, setLanguage] = useState(() => storedUiLanguage());

  useEffect(() => subscribeAnalyticsConsent(() => {
    setChoice(analyticsConsent());
    setLanguage(storedUiLanguage());
  }), []);

  if (choice !== null) return null;

  const copy = cookieConsentCopy(language);
  // Ads and Business are separate hosts: the public Cookie Policy lives on immitrip.com.
  const host = window.location.hostname;
  const policyCandidate = host === 'ads.immitrip.com' || host === 'business.immitrip.com'
    ? 'https://immitrip.com/cookies'
    : siteUrl('/cookies');

  const decide = (next: 'granted' | 'denied') => {
    setAnalyticsConsent(next);
    if (next === 'granted') {
      void loadGa4().then((ok) => {
        if (ok) {
          void trackPageView(`${window.location.pathname}${window.location.search}`, document.title);
        }
      });
    }
  };

  return (
    <div className="ga4-consent" role="dialog" aria-labelledby="ga4-consent-title" aria-describedby="ga4-consent-body">
      <h2 id="ga4-consent-title">{copy.title}</h2>
      <p id="ga4-consent-body">
        {copy.body}{' '}
        <a href={safeExternalHref(policyCandidate)}>{copy.policy}</a>
      </p>
      <div className="ga4-consent-actions">
        <button type="button" className="ga4-consent-accept" onClick={() => decide('granted')}>
          {copy.accept}
        </button>
        <button type="button" className="ga4-consent-reject" onClick={() => decide('denied')}>
          {copy.reject}
        </button>
      </div>
    </div>
  );
}
