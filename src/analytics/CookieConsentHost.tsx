import { CookieConsentBanner } from './CookieConsentBanner';
import { Ga4RouteTracker } from './Ga4RouteTracker';

/** Banner + SPA page-view tracker. Mount once inside each product's Router. */
export function CookieConsentHost() {
  return (
    <>
      <Ga4RouteTracker />
      <CookieConsentBanner />
    </>
  );
}
