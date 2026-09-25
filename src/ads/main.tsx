import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AdsErrorBoundary } from './AdsErrorBoundary';
import { hideBootSplash } from '../lib/bootSplash';
import { AdsApp } from './AdsApp';
import { applyTheme, readTheme } from './theme';
import { removeStaleSocialWorker } from './staleWorker';
import './ads.css';

/**
 * Entry point for ads.immitrip.com. Loaded ONLY on the Ads host — by src/ads/entry.tsx (ads.html)
 * or by the host router in src/main.tsx — so none of this code is downloaded by HIMMIH visitors
 * and none of HIMMIH's social shell is evaluated here. The social app's Service Worker,
 * Supabase client, persisted query cache and realtime channels are never started: Ads talks
 * only to its own same-origin API with an HttpOnly session cookie.
 */
export function startAdsApp(): void {
  document.title = 'HIMMIH Ads';
  applyTheme(readTheme());
  void removeStaleSocialWorker();
  const description = document.querySelector('meta[name="description"]');
  description?.setAttribute('content', 'HIMMIH Ads — reach people planning where to travel, study, live and build their future.');

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AdsErrorBoundary>
        <BrowserRouter>
          <AdsApp />
        </BrowserRouter>
      </AdsErrorBoundary>
    </StrictMode>,
  );
  requestAnimationFrame(() => requestAnimationFrame(hideBootSplash));
}
