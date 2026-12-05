import { startVisionPreferences } from '../lib/visionPreferences';
import { applyStoredReduceMotion } from '../lib/reduceMotion';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { BusinessErrorBoundary } from './BusinessErrorBoundary';
import { hideBootSplash } from '../lib/bootSplash';
import { BusinessApp } from './BusinessApp';
import { applyTheme, forgetCarriedTheme, readTheme } from './theme';
import { BusinessLanguageProvider, bootBusinessLanguage, t } from './i18n';
import { loadPlatformFonts } from '../lib/platformFonts';
import './business.css';

loadPlatformFonts();

/**
 * Entry point for business.immitrip.com. Loaded ONLY on the Business host — by
 * src/business/entry.tsx (business.html) or by the host router in src/main.tsx — so none of this
 * code is downloaded by HIMMIH or Ads visitors, and neither HIMMIH's social shell nor Ads Manager
 * is evaluated here. No Supabase client, Service Worker or persisted cache is started: Business
 * talks only to its own same-origin API with an HttpOnly session cookie.
 */
export async function startBusinessApp(): Promise<void> {
  applyTheme(readTheme());
  // Acessibilidade › Visão on this device (text size, reading spacing, high contrast).
  startVisionPreferences();
  applyStoredReduceMotion();
  forgetCarriedTheme();
  const language = await bootBusinessLanguage();

  document.title = 'HIMMIH Business';
  document.querySelector('meta[name="description"]')?.setAttribute('content', t('meta.description'));

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <BusinessLanguageProvider initialLanguage={language}>
        <BusinessErrorBoundary>
          <BrowserRouter>
            <BusinessApp />
          </BrowserRouter>
        </BusinessErrorBoundary>
      </BusinessLanguageProvider>
    </StrictMode>,
  );
  requestAnimationFrame(() => requestAnimationFrame(hideBootSplash));
}
