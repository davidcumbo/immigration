/**
 * The RealtimeKit UI, painted with the platform's own tokens (AGENTS.md): pure black canvas,
 * #131315 cards, #34353A borders, white type, the X blue for the brand with BLACK type on it —
 * and no red anywhere: the kit's `danger` (the leave button, "mic off" badges) takes the grey
 * `--color-danger` means on this platform, since the kit paints danger as a FILL and the owner's
 * one red is for error text alone. These are the kit's token names (realtimekit-ui
 * design-tokens.d.ts: brand 300–700, background 1000–600, text, text-on-brand, video-bg, danger,
 * success, warning), handed to its `provideRtkDesignSystem`, which writes them as `--rtk-*` custom
 * properties on the element it is given.
 *
 * This file imports nothing from the SDK on purpose — the SDK is one lazy chunk, imported by
 * MentoringCallPage.tsx alone — so the page passes the kit's function in.
 */

export type RtkBorderRadius = 'sharp' | 'rounded' | 'extra-rounded' | 'circular';
export type RtkBorderWidth = 'none' | 'thin' | 'fat';
export type RtkTheme = 'darkest' | 'dark' | 'light';

/** The subset of the kit's DesignTokens this theme sets; structurally the kit's own type. */
export interface RtkDesignTokens {
  theme?: RtkTheme;
  borderRadius?: RtkBorderRadius;
  borderWidth?: RtkBorderWidth;
  spacingBase?: number;
  fontFamily?: string;
  colors?: {
    brand?: { 300?: string; 400?: string; 500?: string; 600?: string; 700?: string };
    background?: { 1000?: string; 900?: string; 800?: string; 700?: string; 600?: string };
    text?: string;
    'text-on-brand'?: string;
    'video-bg'?: string;
    danger?: string;
    success?: string;
    warning?: string;
  };
}

export type ProvideRtkDesignSystem = (el: HTMLElement, tokens: RtkDesignTokens) => void;

const BRAND = '#1d9bf0';
const BRAND_HOVER = '#1a8cd8';
/** --color-danger on the dark theme (index.css): destructive, and grey. */
const DANGER_GREY = '#818384';

/** index.css `--font-sans`, for the kit's text when the page's computed font cannot be read. */
const PLATFORM_FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, "Helvetica Neue", Helvetica, Arial, sans-serif';

/** #rrggbb mixed towards white (amount > 0) or black (amount < 0) by a fraction of the distance. */
export function shade(hex: string, amount: number): string {
  const value = Number.parseInt(hex.slice(1), 16);
  const channel = (shift: number) => {
    const c = (value >> shift) & 0xff;
    const target = amount >= 0 ? 255 : 0;
    const mixed = Math.round(c + (target - c) * Math.abs(amount));
    return Math.min(255, Math.max(0, mixed)).toString(16).padStart(2, '0');
  };
  return `#${channel(16)}${channel(8)}${channel(0)}`;
}

/** The platform's palette in the kit's names. 500/600 are the brand tokens; the other brand shades are derived from them. */
export const RTK_PLATFORM_TOKENS: RtkDesignTokens = {
  // 'darkest' is the kit's nearest preset; every colour it sets is overridden below.
  theme: 'darkest',
  // The kit's radii are presets, not values: extra-rounded (8/16/24) is the step nearest the
  // platform's 14px card radius; sharp and rounded read as another product.
  borderRadius: 'extra-rounded',
  borderWidth: 'thin',
  colors: {
    brand: {
      300: shade(BRAND, 0.4),
      400: shade(BRAND, 0.2),
      500: BRAND,
      600: BRAND_HOVER,
      700: shade(BRAND_HOVER, -0.12),
    },
    background: {
      1000: '#000000',
      900: '#0A0A0B',
      800: '#131315',
      700: '#34353A',
      600: '#34353A',
    },
    text: '#ffffff',
    'text-on-brand': '#000000',
    'video-bg': '#131315',
    danger: DANGER_GREY,
    warning: DANGER_GREY,
    success: BRAND,
  },
};

/**
 * Applies the platform theme to `el` through the kit's own `provideRtkDesignSystem`. The kit also
 * paints the preset's theme onto <html> on its own (RtkMeeting.connectedCallback); custom
 * properties inherit from the nearest ancestor that sets them, so the call page's element wins
 * for everything drawn inside it. The font is the page's computed one, so the call reads in the
 * same face as the rest of the app whatever index.css chooses next.
 */
export function applyRtkTheme(el: HTMLElement, provide: ProvideRtkDesignSystem): void {
  let fontFamily = PLATFORM_FONT;
  try {
    const computed = typeof getComputedStyle === 'function' ? getComputedStyle(document.body).fontFamily : '';
    if (computed) fontFamily = computed;
  } catch {
    // A detached document: the platform stack above.
  }
  provide(el, { ...RTK_PLATFORM_TOKENS, fontFamily });
}
