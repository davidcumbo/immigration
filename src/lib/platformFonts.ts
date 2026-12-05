/**
 * Platform UI faces — Manrope (body), Sora (display), Grand Hotel (wordmark script).
 * Loaded once after first paint is scheduled; `display=swap` keeps text visible on the fallback
 * until the files arrive. Newsreader / Caveat stay on loadEditorialFont (content only).
 */

export const PLATFORM_FONTS_URL =
  'https://fonts.googleapis.com/css2?family=Grand+Hotel&family=Manrope:wght@400;500;600;700;800&family=Sora:wght@400;500;600;700;800&display=swap';

/** Idempotent. Safe to call from every surface entry. */
export function loadPlatformFonts(): void {
  if (typeof document === 'undefined' || document.querySelector('link[data-platform-fonts]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = PLATFORM_FONTS_URL;
  link.dataset.platformFonts = '';
  document.head.appendChild(link);
}
