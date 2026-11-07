/**
 * Entry for ads.html — the HTML document ads.immitrip.com is served (docs/himmih-ads.md §2).
 * It references only HIMMIH Ads: no HIMMIH social module, stylesheet, Service Worker or font is
 * downloaded on this path. src/main.tsx remains the fallback entry if a request for the Ads host
 * ever receives index.html, and still runs only Ads there.
 */
import { installTextInputSecurity } from '../lib/installTextInputSecurity';
import { installChunkRecovery } from '../lib/chunkRecovery';
import { installNoPageZoom, undoBrowserPageZoom } from '../lib/noPageZoom';
import { installTouchScrollGuard } from '../lib/scrollLock';
import { hideBootSplash } from '../lib/bootSplash';
import { surfaceForHostname } from '../surface';
import { startAdsApp } from './main';
import { applyDocumentLanguage, peekAdsLanguage } from './i18n/language';
import { loadAdsDictionary } from './i18n/load';

installChunkRecovery();
installTextInputSecurity();
installNoPageZoom();
undoBrowserPageZoom();
// A touch never scrolls the page under an open layer (lib/scrollLock.ts).
installTouchScrollGuard();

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
  // only answers on the Ads host, so render a plain notice instead of a broken app — in the
  // reader's HIMMIH language (this origin's storage IS HIMMIH's; read it, never write it).
  const root = document.getElementById('root');
  const show = (text: string) => {
    hideBootSplash();
    if (!root) return;
    const link = document.createElement('a');
    link.href = 'https://ads.immitrip.com/';
    link.textContent = text;
    link.className = 'ads-btn-primary';
    const wrap = document.createElement('div');
    wrap.className = 'ads-root flex items-center justify-center';
    wrap.append(link);
    root.replaceChildren(wrap);
  };
  const language = peekAdsLanguage();
  // loadAdsDictionary never rejects (English, then empty, on failure) — the English sentence is the
  // last resort for an empty dictionary.
  void loadAdsDictionary(language).then((dictionary) => {
    applyDocumentLanguage(language);
    show(dictionary['wrongHost.open'] ?? 'Open HIMMIH Ads at ads.immitrip.com');
  });
}
