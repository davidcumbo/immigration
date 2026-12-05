import { startVisionPreferences } from '../lib/visionPreferences';
import { applyStoredReduceMotion } from '../lib/reduceMotion';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AdsErrorBoundary } from './AdsErrorBoundary';
import { hideBootSplash } from '../lib/bootSplash';
import { AdsApp } from './AdsApp';
import { applyTheme, forgetCarriedTheme, readTheme } from './theme';
import { removeStaleSocialWorker } from './staleWorker';
import { AdsLanguageProvider, bootAdsLanguage, t } from './i18n';
import { loadPlatformFonts } from '../lib/platformFonts';
import './ads.css';

loadPlatformFonts();

/**
 * Entry point for ads.immitrip.com. Loaded ONLY on the Ads host — by src/ads/entry.tsx (ads.html)
 * or by the host router in src/main.tsx — so none of this code is downloaded by HIMMIH visitors
 * and none of HIMMIH's social shell is evaluated here. The social app's Service Worker,
 * Supabase client, persisted query cache and realtime channels are never started: Ads talks
 * only to its own same-origin API with an HttpOnly session cookie.
 *
 * Async because the reader's dictionary is loaded BEFORE the first render, so a Portuguese
 * reader never sees the page in English first; the boot splash stays up for that short wait.
 * `bootAdsLanguage` never rejects (it falls back to English, then to an empty dictionary).
 */
export async function startAdsApp(): Promise<void> {
  applyTheme(readTheme());
  forgetCarriedTheme();
  // Acessibilidade › Visão on this device (text size, reading spacing, high contrast).
  startVisionPreferences();
  applyStoredReduceMotion();
  void removeStaleSocialWorker();
  const language = await bootAdsLanguage();

  document.title = 'HIMMIH Ads';
  document.querySelector('meta[name="description"]')?.setAttribute('content', t('meta.description'));

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AdsLanguageProvider initialLanguage={language}>
        <AdsErrorBoundary>
          <BrowserRouter>
            <AdsApp />
          </BrowserRouter>
        </AdsErrorBoundary>
      </AdsLanguageProvider>
    </StrictMode>,
  );
  requestAnimationFrame(() => requestAnimationFrame(hideBootSplash));
}
