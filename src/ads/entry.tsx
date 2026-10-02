/**
 * Entry for ads.html — the HTML document ads.immitrip.com is served (docs/himmih-ads.md §2).
 * It references only HIMMIH Ads: no HIMMIH social module, stylesheet, Service Worker or font is
 * downloaded on this path. src/main.tsx remains the fallback entry if a request for the Ads host
 * ever receives index.html, and still runs only Ads there.
 */
import { installTextInputSecurity } from '../lib/installTextInputSecurity';
import { installChunkRecovery } from '../lib/chunkRecovery';
import { hideBootSplash } from '../lib/bootSplash';
import { surfaceForHostname } from '../surface';
import { startAdsApp } from './main';

installChunkRecovery();
installTextInputSecurity();

if (surfaceForHostname(window.location.hostname) === 'ads') {
  // startAdsApp is async (it loads the reader's language before rendering). Anything that still
  // fails must not leave the launch screen up forever with nothing behind it — the same guard
  // src/main.tsx puts around the host router.
  startAdsApp().catch((error: unknown) => {
    console.error('HIMMIH Ads failed to start:', error);
    hideBootSplash();
  });
} else {
  // ads.html reached on a HIMMIH host (e.g. someone opened /ads directly). Ads Manager's API
  // only answers on the Ads host, so render a plain notice instead of a broken app.
  hideBootSplash();
  const root = document.getElementById('root');
  if (root) {
    const link = document.createElement('a');
    link.href = 'https://ads.immitrip.com/';
    link.textContent = 'Open HIMMIH Ads at ads.immitrip.com';
    link.className = 'ads-btn-primary';
    const wrap = document.createElement('div');
    wrap.className = 'ads-root flex items-center justify-center';
    wrap.append(link);
    root.replaceChildren(wrap);
  }
}
