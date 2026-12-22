import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { analyticsConsentGranted, subscribeAnalyticsConsent } from '../lib/analytics/cookieConsent';
import { loadGa4, trackPageView } from '../lib/analytics/ga4';

/**
 * Sends a GA4 page_view on the first paint and on every client-side navigation.
 * Does nothing until analytics consent is granted. Mount inside a Router.
 */
export function Ga4RouteTracker() {
  const location = useLocation();
  const path = `${location.pathname}${location.search}`;

  useEffect(() => {
    const send = () => {
      if (!analyticsConsentGranted()) return;
      void loadGa4().then((ok) => {
        if (ok) void trackPageView(path, document.title);
      });
    };
    send();
    return subscribeAnalyticsConsent(send);
  }, [path]);

  return null;
}
