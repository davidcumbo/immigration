/**
 * Entry for business.html — the HTML document business.immitrip.com is served (a zone URL
 * rewrite; docs/himmih-business.md). It references only HIMMIH Business: no HIMMIH social or Ads
 * module, stylesheet, Service Worker or font is downloaded on this path. src/main.tsx remains the
 * fallback entry if the Business host ever receives index.html, and still runs only Business there.
 */
import { installTextInputSecurity } from '../lib/installTextInputSecurity';
import { installChunkRecovery } from '../lib/chunkRecovery';
import { installNoPageZoom, undoBrowserPageZoom } from '../lib/noPageZoom';
import { installTouchScrollGuard } from '../lib/scrollLock';
import { hideBootSplash } from '../lib/bootSplash';
import { surfaceForHostname } from '../surface';
import { startBusinessApp } from './main';
import { applyDocumentLanguage, peekBusinessLanguage } from './i18n/language';
import { loadBusinessDictionary } from './i18n/load';

installChunkRecovery();
installTextInputSecurity();
installNoPageZoom();
undoBrowserPageZoom();
// A touch never scrolls the page under an open layer (lib/scrollLock.ts).
installTouchScrollGuard();

if (surfaceForHostname(window.location.hostname) === 'business') {
  startBusinessApp().catch((error: unknown) => {
    console.error('HIMMIH Business failed to start:', error);
    hideBootSplash();
  });
} else {
  // business.html reached on another host (someone opened /business directly). The Business API
  // only answers on the Business host, so render a plain link instead of a broken app.
  const root = document.getElementById('root');
  const show = (text: string) => {
    hideBootSplash();
    if (!root) return;
    const link = document.createElement('a');
    link.href = 'https://business.immitrip.com/';
    link.textContent = text;
    link.className = 'biz-btn-primary';
    const wrap = document.createElement('div');
    wrap.className = 'biz-root flex items-center justify-center';
    wrap.append(link);
    root.replaceChildren(wrap);
  };
  const language = peekBusinessLanguage();
  void loadBusinessDictionary(language).then((dictionary) => {
    applyDocumentLanguage(language);
    show(dictionary['wrongHost.open'] ?? 'Open HIMMIH Business at business.immitrip.com');
  });
}
