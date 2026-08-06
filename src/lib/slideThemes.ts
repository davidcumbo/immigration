/**
 * Slide backgrounds for carousel posts.
 *
 * Readability is a hard requirement: the author picks a background, the text
 * colour is derived from it (never chosen by hand), so an illegible slide can't
 * be produced. Every preset below clears WCAG AAA (7:1) against its derived
 * text colour — verified by `contrastRatio` in the unit tests.
 */

export interface SlideTheme {
  /** Stable key stored nowhere — the hex is the source of truth. Used for i18n + React keys. */
  key: string;
  /** Portuguese label, used as the fallback when no translation exists. */
  label: string;
  hex: string;
}

/** Fallback background — mirrors the DB default in `post_slides.background_color`. */
export const DEFAULT_SLIDE_COLOR = '#1B4551';

/**
 * Muted, editorial palette (Apple / Notion / Linear / Stripe register).
 * No neon, no fluorescent, no fully saturated hues.
 */
export const SLIDE_THEMES: SlideTheme[] = [
  { key: 'petrolBlue', label: 'Azul petróleo', hex: '#1B4551' },
  { key: 'navyBlue', label: 'Azul marinho', hex: '#16243F' },
  { key: 'graphiteGrey', label: 'Cinza grafite', hex: '#2A2C31' },
  { key: 'forestGreen', label: 'Verde floresta', hex: '#1D3A2E' },
  { key: 'oliveGreen', label: 'Verde oliva', hex: '#3A4028' },
  { key: 'terracotta', label: 'Terracota', hex: '#7A3F2D' },
  { key: 'coffeeBrown', label: 'Marrom café', hex: '#3D2B22' },
  { key: 'burgundy', label: 'Bordô', hex: '#4A1F2B' },
  { key: 'deepPurple', label: 'Roxo profundo', hex: '#33254A' },
  { key: 'cream', label: 'Creme', hex: '#F5EFE1' },
  { key: 'sand', label: 'Areia', hex: '#E9DEC9' },
  { key: 'beige', label: 'Bege', hex: '#EFE6D6' },
];

const LIGHT_TEXT = '#FFFFFF';
/**
 * Pure black, deliberately — not a soft near-black. With #1A1A17 a mid grey like
 * #808080 tops out at 4.42:1, i.e. below AA, which would let an author create an
 * unreadable slide. Pure white / pure black is the only pair where the better of
 * the two always clears AA (worst case ≈ 4.58:1, at the luminance where they tie).
 */
const DARK_TEXT = '#000000';

/** WCAG AA for body text. Any background reaches at least 4.58:1 with one of the two text colours. */
export const WCAG_AA = 4.5;
/** WCAG AAA — used only to badge a colour as "excellent", never to block one. */
export const WCAG_AAA = 7;

export function normalizeHex(input: string | null | undefined): string {
  if (!input) return DEFAULT_SLIDE_COLOR;
  let hex = input.trim();
  if (!hex.startsWith('#')) hex = `#${hex}`;
  // Expand #abc → #aabbcc
  if (/^#[0-9a-f]{3}$/i.test(hex)) {
    hex = `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`;
  }
  return /^#[0-9a-f]{6}$/i.test(hex) ? hex.toUpperCase() : DEFAULT_SLIDE_COLOR;
}

function hexToRgb(hex: string): [number, number, number] {
  const safe = normalizeHex(hex);
  return [
    parseInt(safe.slice(1, 3), 16),
    parseInt(safe.slice(3, 5), 16),
    parseInt(safe.slice(5, 7), 16),
  ];
}

/** WCAG 2.x relative luminance. */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colours, 1:1 … 21:1. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * The text colour for a background — always the one with the higher contrast.
 * Dark background → white text. Light background → near-black text.
 */
export function slideTextColor(background: string): string {
  return contrastRatio(background, LIGHT_TEXT) >= contrastRatio(background, DARK_TEXT)
    ? LIGHT_TEXT
    : DARK_TEXT;
}

export interface SlidePalette {
  background: string;
  /** Primary text — guaranteed ≥ 4.58:1 against the background. */
  text: string;
  /** Secondary text (labels, list bullets, captions). Still comfortably readable. */
  muted: string;
  /** Hairline borders (table cells, quote bars, dividers). */
  border: string;
  /** Translucent fill for chips/badges drawn on top of the slide. */
  fill: string;
  contrast: number;
  isDark: boolean;
}

/** Everything a slide needs to paint itself legibly, derived from the background alone. */
export function getSlidePalette(background: string): SlidePalette {
  const bg = normalizeHex(background);
  const text = slideTextColor(bg);
  const isDark = text === LIGHT_TEXT;
  return {
    background: bg,
    text,
    muted: isDark ? 'rgba(255,255,255,0.78)' : 'rgba(0,0,0,0.72)',
    border: isDark ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.18)',
    fill: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)',
    contrast: contrastRatio(bg, text),
    isDark,
  };
}

export type ContrastGrade = 'AAA' | 'AA' | 'fail';

export function gradeContrast(background: string): ContrastGrade {
  const ratio = contrastRatio(background, slideTextColor(background));
  if (ratio >= WCAG_AAA) return 'AAA';
  if (ratio >= WCAG_AA) return 'AA';
  return 'fail';
}

/**
 * Flags backgrounds that are technically readable but visually loud (neon /
 * fluorescent / fully saturated). Used to nudge the author, never to block.
 */
export function isGarishColor(background: string): boolean {
  const [r, g, b] = hexToRgb(background).map((c) => c / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const saturation = max === 0 ? 0 : (max - min) / max;
  return saturation > 0.72 && max > 0.75;
}
