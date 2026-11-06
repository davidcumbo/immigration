/**
 * Settings › Acessibilidade › Visão: the text size, reading spacing and high contrast a member
 * chooses for immitrip.com (the owner, 2026-11-06). Put on <html> as data attributes that
 * src/index.css reads (`data-text-scale`, `data-reading-spacing`, `data-contrast`).
 *
 * Kept on this device only (localStorage), like "reduce motion" (reduceMotion.ts): how big the
 * words need to be is a property of the screen in front of the person — a phone and a large
 * monitor want different sizes — and the phone's own text and contrast settings are per device
 * too. Every read and write tolerates a storage that is missing or refuses.
 *
 * High contrast also follows the operating system ("Increase contrast", `prefers-contrast: more`):
 * on while the system asks for it, whatever the switch says — the same rule reduce motion follows.
 */

/** The text sizes offered, as multipliers of the platform's own sizes (100% to 200%). */
export const TEXT_SCALES = [1, 1.15, 1.3, 1.5, 1.75, 2] as const;
export type TextScale = (typeof TEXT_SCALES)[number];

const KEY_SCALE = 'a11y-text-scale';
const KEY_SPACING = 'a11y-reading-spacing';
const KEY_CONTRAST = 'a11y-high-contrast';
const CONTRAST_QUERY = '(prefers-contrast: more)';
const listeners = new Set<() => void>();

function read(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}
function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* no storage: the choice still applies to this page */
  }
}

export function isTextScale(value: unknown): value is TextScale {
  return typeof value === 'number' && (TEXT_SCALES as readonly number[]).includes(value);
}

/** The text size this device remembers (1 = the platform's own sizes). */
export function textScaleChosen(): TextScale {
  const stored = Number(read(KEY_SCALE));
  return isTextScale(stored) ? stored : 1;
}

export function readingSpacingChosen(): boolean {
  return read(KEY_SPACING) === 'true';
}

/** The member's own high-contrast switch, as this device remembers it. */
export function highContrastChosen(): boolean {
  return read(KEY_CONTRAST) === 'true';
}

/** The operating system asks for more contrast, when the browser can say. */
export function systemPrefersMoreContrast(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(CONTRAST_QUERY).matches;
}

/** Puts this device's choices on <html>. Safe to call any number of times. */
export function applyVisionPreferences(root: HTMLElement | null = typeof document !== 'undefined' ? document.documentElement : null): void {
  if (!root) return;
  const scale = textScaleChosen();
  if (scale === 1) delete root.dataset.textScale;
  else root.dataset.textScale = String(scale);
  if (readingSpacingChosen()) root.dataset.readingSpacing = 'true';
  else delete root.dataset.readingSpacing;
  if (highContrastChosen() || systemPrefersMoreContrast()) root.dataset.contrast = 'high';
  else delete root.dataset.contrast;
}

function changed(): void {
  applyVisionPreferences();
  for (const listener of listeners) listener();
}

export function setTextScale(scale: TextScale): void {
  write(KEY_SCALE, scale === 1 ? null : String(scale));
  changed();
}

export function setReadingSpacing(on: boolean): void {
  write(KEY_SPACING, on ? 'true' : null);
  changed();
}

export function setHighContrast(on: boolean): void {
  write(KEY_CONTRAST, on ? 'true' : null);
  changed();
}

/** Told whenever a choice changes here, or the system's contrast setting changes. */
export function subscribeVisionPreferences(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let watching = false;
/**
 * Applies the remembered choices once, at startup, and keeps following the system's contrast
 * setting while the page is open.
 */
export function startVisionPreferences(): void {
  applyVisionPreferences();
  if (watching || typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
  watching = true;
  const query = window.matchMedia(CONTRAST_QUERY);
  const onChange = () => changed();
  if (typeof query.addEventListener === 'function') query.addEventListener('change', onChange);
  else if (typeof (query as MediaQueryList).addListener === 'function') (query as MediaQueryList).addListener(onChange);
}
