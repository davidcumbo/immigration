import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { hideBootSplash } from '../lib/bootSplash';
import { AdsApp } from './AdsApp';
import './ads.css';

/**
 * Entry point for ads.immitrip.com. Loaded by src/main.tsx as a separate chunk ONLY on the Ads
 * host, so none of this code is downloaded by HIMMIH visitors. The social app's Service
 * Worker, Supabase client, persisted query cache and realtime channels are never started here:
 * Ads talks only to its own same-origin API with an HttpOnly session cookie.
 */
export function startAdsApp(): void {
  document.title = 'HIMMIH Ads';
  document.documentElement.dataset.theme = 'dark';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#1a1a1b');
  const description = document.querySelector('meta[name="description"]');
  description?.setAttribute('content', 'HIMMIH Ads — reach people planning their next journey, study or migration.');

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ErrorBoundary>
        <BrowserRouter>
          <AdsApp />
        </BrowserRouter>
      </ErrorBoundary>
    </StrictMode>,
  );
  requestAnimationFrame(() => requestAnimationFrame(hideBootSplash));
}
