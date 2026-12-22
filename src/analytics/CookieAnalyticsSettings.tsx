import { useEffect, useState } from 'react';
import {
  analyticsConsentGranted,
  setAnalyticsConsent,
  subscribeAnalyticsConsent,
} from '../lib/analytics/cookieConsent';
import { cookieConsentCopy, storedUiLanguage } from '../lib/analytics/cookieConsentCopy';
import { loadGa4 } from '../lib/analytics/ga4';
import './analytics.css';

/**
 * Withdraw or restore analytics consent after the first banner choice.
 * Words come from cookieConsentCopy so Ads and Business can mount this too.
 */
export function CookieAnalyticsSettings() {
  const [on, setOn] = useState(() => analyticsConsentGranted());
  const copy = cookieConsentCopy(storedUiLanguage());

  useEffect(() => subscribeAnalyticsConsent(() => setOn(analyticsConsentGranted())), []);

  return (
    <div className="ga4-settings">
      <div>
        <h2>{copy.settingsTitle}</h2>
        <p>{copy.settingsDesc}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={copy.settingsTitle}
        onClick={() => {
          const next = !on;
          setAnalyticsConsent(next ? 'granted' : 'denied');
          if (next) void loadGa4();
        }}
      >
        <span aria-hidden="true" />
      </button>
    </div>
  );
}
