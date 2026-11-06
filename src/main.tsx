/**
 * Application entry: picks the product surface BEFORE any application code loads.
 *
 *   immitrip.com, www.immitrip.com, previews  ->  ./socialMain      (HIMMIH)
 *   ads.immitrip.com                          ->  ./ads/main         (HIMMIH Ads Manager)
 *   business.immitrip.com                     ->  ./business/main    (HIMMIH Business)
 *
 * It deliberately imports no application module statically, so the Ads and Business hosts never
 * evaluate the social shell (App, Navigation, Feed, Stories, the Supabase client, the Service Worker, social
 * CSS) and HIMMIH never evaluates Ads Manager. index.html carries download-only preload hints
 * for HIMMIH so its cold load is as fast as when App was a static import (vite/surfacePreload.ts).
 *
 * ads.immitrip.com and business.immitrip.com are normally served ads.html / business.html instead
 * (zone URL rewrites; see docs/himmih-ads.md and docs/himmih-business.md), which never reference
 * HIMMIH code at all. This router is the guarantee
 * that holds even without that rule: whatever HTML a host receives, only its own surface runs.
 */
import { installTextInputSecurity } from './lib/installTextInputSecurity';
import { hideBootSplash } from './lib/bootSplash';
import { installChunkRecovery } from './lib/chunkRecovery';
import { installNoPageZoom } from './lib/noPageZoom';
import { NATIVE_BUILD, isNativeApp } from './lib/platform';
import { loadSurface, surfaceForHostname, type Surface, type SurfaceLoaders } from './surface';

installChunkRecovery();
installTextInputSecurity();
installNoPageZoom();

// The native app is HIMMIH only (startSurface below), so its build carries neither Ads Manager nor
// HIMMIH Business: both are sold and paid for on their own web hosts, never in the app (AGENTS.md,
// "The app sells nothing"; scripts/app-bundle-check.mjs verifies dist-app). NATIVE_BUILD is a
// build-time constant: each build keeps only its own branch.
const loaders: SurfaceLoaders = {
  social: () => import('./socialMain'),
  ads: NATIVE_BUILD ? () => import('./socialMain') : () => import('./ads/main').then(({ startAdsApp }) => startAdsApp()),
  business: NATIVE_BUILD ? () => import('./socialMain') : () => import('./business/main').then(({ startBusinessApp }) => startBusinessApp()),
};

/** A plugin that never answers must not hold the first screen: past this, the app starts without the bridge. */
const NATIVE_START_TIMEOUT_MS = 4000;

/**
 * The native app (docs/mobile-app.md) is always HIMMIH, whatever name its WebView gives its own
 * origin, and its bridge — the session's keychain storage above all — is installed before any
 * application module loads. The web build folds this away: NATIVE_BUILD is a constant false.
 */
async function startSurface(): Promise<unknown> {
  let surface: Surface = surfaceForHostname(window.location.hostname);
  if (NATIVE_BUILD && isNativeApp()) {
    surface = 'social';
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(() => {
        console.warn('HIMMIH native bridge: not ready after %d ms; starting without it', NATIVE_START_TIMEOUT_MS);
        resolve();
      }, NATIVE_START_TIMEOUT_MS);
      import('./native')
        .then((native) => native.startNative())
        // The app still starts, as the web does: the bridge's features are what is missing, not the page.
        .catch((error: unknown) => console.error('HIMMIH native bridge failed to start:', error))
        .finally(() => {
          window.clearTimeout(timer);
          resolve();
        });
    });
  }
  return loadSurface(surface, loaders);
}

void startSurface().catch((error: unknown) => {
  // vite:preloadError above handles a stale chunk with one guarded reload; anything else
  // must not leave the static launch screen up forever — nor fail without a trace.
  console.error('HIMMIH failed to start:', error);
  hideBootSplash();
});
