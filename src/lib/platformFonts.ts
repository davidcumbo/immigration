/**
 * Platform UI face — Inter only.
 *
 * The WOFF2 variable face is declared in `src/lib/typography/tokens.css` and
 * emitted by Vite into every surface bundle (social, Business, Ads, console).
 * This hook stays as the single call site every entry imports, so a future
 * preload or measurement change only lands here. It is intentionally a no-op
 * for network fetches: a second `/fonts/inter/` stylesheet would double-download
 * the same face under a different URL.
 */

/** Canonical static copy (Pages publicDir / docs / LICENSE). Not fetched at runtime. */
export const PLATFORM_FONTS_URL = '/fonts/inter/inter.css';

/** Idempotent. Safe to call from every surface entry. */
export function loadPlatformFonts(): void {
  // Face arrives with the CSS bundle via tokens.css @font-face.
}
