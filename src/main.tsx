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
import { NATIVE_BUILD } from './lib/platform';
import { loadSurface, surfaceForHostname, type Surface, type SurfaceLoaders } from './surface';

installChunkRecovery();
installTextInputSecurity();
installNoPageZoom();

// The native app is React Native (apps/mobile/) and carries neither Ads Manager nor HIMMIH
// Business: both are sold and paid for on their own web hosts, never in the app (AGENTS.md,
// "The app sells nothing"). NATIVE_BUILD is a build-time constant: each build keeps only its
// own branch.
const loaders: SurfaceLoaders = {
  social: () => import('./socialMain'),
  ads: NATIVE_BUILD ? () => import('./socialMain') : () => import('./ads/main').then(({ startAdsApp }) => startAdsApp()),
  business: NATIVE_BUILD ? () => import('./socialMain') : () => import('./business/main').then(({ startBusinessApp }) => startBusinessApp()),
};

/**
 * The native app is React Native now (apps/mobile/, docs/mobile-app.md) — this entry is the
 * web only. The old WebView app (src/native/) was removed; NATIVE_BUILD stays as a
 * build-time constant (false on the web) so the surface router below keeps one branch.
 */
async function startSurface(): Promise<unknown> {
  const surface: Surface = surfaceForHostname(window.location.hostname);
  return loadSurface(surface, loaders);
}

void startSurface().catch((error: unknown) => {
  // vite:preloadError above handles a stale chunk with one guarded reload; anything else
  // must not leave the static launch screen up forever — nor fail without a trace.
  console.error('HIMMIH failed to start:', error);
  hideBootSplash();
});
