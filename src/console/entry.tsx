/**
 * Entry for console.html — the staff console (vite.console.config.ts builds it on its own into
 * dist-console; worker/console/index.ts serves it behind Cloudflare Access). It is never part of
 * the public build: immitrip.com carries no admin or employee code at all.
 *
 * Deliberately absent here, unlike the public entry: the Service Worker (nothing staff-only is
 * cached on disk), the persisted query cache, Web Vitals and any third-party font or script.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { installTextInputSecurity } from '../lib/installTextInputSecurity';
import { installChunkRecovery } from '../lib/chunkRecovery';
import { installScrollLockGuard, installTouchScrollGuard } from '../lib/scrollLock';
import { loadLocale } from '../lib/i18n/loadLocale';
import { resolveInitialLanguage } from '../lib/i18n/language';
import { loadPlatformFonts } from '../lib/platformFonts';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { ConsoleApp } from './ConsoleApp';
import '../index.css';
import '../components/ui/surface.css';

installChunkRecovery();
installTextInputSecurity();
loadPlatformFonts();

let storedTheme: string | null = null;
try { storedTheme = localStorage.getItem('theme'); } catch { /* storage blocked: dark */ }
// Pink rides on the light theme and Preto e branco on the dark one (lib/themeModes.ts); the staff
// console keeps its own colours, so only the base theme carries over.
document.documentElement.dataset.theme = storedTheme === 'light' || storedTheme === 'pink' ? 'light' : 'dark';

loadLocale(resolveInitialLanguage())
  .catch(() => { /* loadLocale degrades internally; render regardless */ })
  .finally(() => {
    installScrollLockGuard((cleared) => console.warn('scroll_lock_orphan_cleared', cleared.join(',')));
    installTouchScrollGuard();
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <ErrorBoundary>
          <BrowserRouter>
            <ConsoleApp />
          </BrowserRouter>
        </ErrorBoundary>
      </StrictMode>,
    );
  });
