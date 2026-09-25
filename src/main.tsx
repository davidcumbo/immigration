/**
 * Application entry: picks the product surface BEFORE any application code loads.
 *
 *   immitrip.com, www.immitrip.com, previews  ->  ./socialMain   (HIMMIH)
 *   ads.immitrip.com                          ->  ./ads/main      (HIMMIH Ads Manager)
 *
 * It deliberately imports no application module statically, so the Ads host never evaluates the
 * social shell (App, Navigation, Feed, Stories, the Supabase client, the Service Worker, social
 * CSS) and HIMMIH never evaluates Ads Manager. index.html carries download-only preload hints
 * for HIMMIH so its cold load is as fast as when App was a static import (vite/surfacePreload.ts).
 *
 * ads.immitrip.com is normally served ads.html instead (a zone URL rewrite; see
 * docs/himmih-ads.md), which never references HIMMIH code at all. This router is the guarantee
 * that holds even without that rule: whatever HTML a host receives, only its own surface runs.
 */
import { installTextInputSecurity } from './lib/installTextInputSecurity';
import { hideBootSplash } from './lib/bootSplash';
import { installChunkRecovery } from './lib/chunkRecovery';
import { loadSurface, surfaceForHostname } from './surface';

installChunkRecovery();
installTextInputSecurity();

void loadSurface(surfaceForHostname(window.location.hostname), {
  social: () => import('./socialMain'),
  ads: () => import('./ads/main').then(({ startAdsApp }) => startAdsApp()),
}).catch((error: unknown) => {
  // vite:preloadError above handles a stale chunk with one guarded reload; anything else
  // must not leave the static launch screen up forever — nor fail without a trace.
  console.error('HIMMIH failed to start:', error);
  hideBootSplash();
});
