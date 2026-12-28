/**
 * HIMMIH TRIP theme for the native app.
 *
 * Tokens are taken from the web platform's single source of truth:
 * - src/index.css (Tailwind theme + semantic tokens)
 * - src/lib/typography/tokens.css (Inter only; sizes 28/24/20/18/16/14/12)
 *
 * The app is dark-first, like the site's default look and the Capacitor
 * splash/background (#000000). Light mode is not shipped in v1: one look,
 * done well, beats two half-done looks on a phone.
 */

export const colors = {
  background: '#000000',
  surface: '#0F0F0F',
  surface2: '#1A1A1A',
  input: '#16181C',
  border: '#2F3336',
  foreground: '#FFFFFF',
  mutedForeground: '#A7A7A7',
  /** Brand accent (web --theme-accent). */
  accent: '#1D9BF0',
  accentHover: '#1A8CD8',
  accentSoft: 'rgba(29, 155, 240, 0.15)',
  accentForeground: '#000000',
  /** Solid CTA: ultra-black on light in the web theme; on the dark app the
   *  accent blue is the CTA so it reads as a button, with black words. */
  cta: '#1D9BF0',
  ctaForeground: '#000000',
  /** #hashtags stay raspberry/pink in every look (web --color-hashtag). */
  hashtag: '#F06AA8',
  success: '#00875A',
  /** Error/warning messages are always red (owner rule, web --theme-error). */
  error: '#C81E1E',
  danger: '#C81E1E',
  gold: '#C9A227',
} as const;

export const fonts = {
  /** Inter only, as on the web. React Native resolves "Inter" when the font
   *  is bundled; until then the platform sans is the fallback. */
  body: 'Inter',
  sans: 'Inter',
} as const;

/** Type scale from src/lib/typography/tokens.css (px). */
export const typeScale = {
  pageTitle: 28,
  sectionTitle: 24,
  cardTitle: 20,
  subsection: 18,
  body: 16,
  bodySecondary: 14,
  nav: 14,
  button: 14,
  input: 16,
  comment: 14,
  meta: 12,
  label: 12,
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

/** Touch targets: at least 44pt (iOS HIG) / 48dp (Android), never smaller. */
export const touchTarget = 48;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  pill: 999,
} as const;
