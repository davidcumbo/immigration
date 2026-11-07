/**
 * Settings › Acessibilidade follows the ACCOUNT, as the look does (the owner, 2026-11-07: "a escolha de
 * acessibilidade está ficando gravado no dispositivo e não na base de dados, como acontece com os modos …
 * melhor corrigir").
 *
 * The choices still live on the device too (visionPreferences.ts, reduceMotion.ts): that is what paints the
 * first frame right. The account (profiles.accessibility, 20261107200000_account_accessibility.sql) is what
 * carries them to another device and between immitrip.com, HIMMIH Business and HIMMIH Ads:
 *  - when a session starts, the account's choices are adopted here (`adoptAccountAccessibility`) — never
 *    saved back;
 *  - an account that never saved any receives this device's, when they are not the defaults;
 *  - a choice the member makes is saved (`onAccessibilityPicked`) — once they stop changing things, and only
 *    when it differs from what the account already holds, so adopting, or the system's own contrast setting
 *    changing, never writes.
 *
 * The shape is the database's, checked the same way on both sides (`parseAccountAccessibility` mirrors
 * accessibility_prefs_valid): an account value this code cannot read is ignored, never half-applied.
 */
import {
  isTextScale, highContrastChosen, readingSpacingChosen, restoreVisionChoices, subscribeVisionPreferences,
  textScaleChosen, visionPresetChosen, type TextScale,
} from './visionPreferences';
import { reduceMotionChosen, setReduceMotion } from './reduceMotion';

export interface AccountAccessibility {
  text_scale: TextScale;
  reading_spacing: boolean;
  high_contrast: boolean;
  reduce_motion: boolean;
  vision_preset: boolean;
}

const BOOLEAN_KEYS = ['reading_spacing', 'high_contrast', 'reduce_motion', 'vision_preset'] as const;
const KEYS: readonly string[] = ['text_scale', ...BOOLEAN_KEYS];

/** The account's value, completed with the defaults — or null when it is absent or not the database's shape. */
export function parseAccountAccessibility(value: unknown): AccountAccessibility | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).some((k) => !KEYS.includes(k))) return null;
  if (v.text_scale !== undefined && !isTextScale(v.text_scale)) return null;
  if (BOOLEAN_KEYS.some((k) => v[k] !== undefined && typeof v[k] !== 'boolean')) return null;
  return {
    text_scale: (v.text_scale as TextScale | undefined) ?? 1,
    reading_spacing: v.reading_spacing === true,
    high_contrast: v.high_contrast === true,
    reduce_motion: v.reduce_motion === true,
    vision_preset: v.vision_preset === true,
  };
}

/** What this device has chosen (the member's own switches — not the system's contrast or motion setting). */
export function deviceAccessibility(): AccountAccessibility {
  return {
    text_scale: textScaleChosen(),
    reading_spacing: readingSpacingChosen(),
    high_contrast: highContrastChosen(),
    reduce_motion: reduceMotionChosen(),
    vision_preset: visionPresetChosen(),
  };
}

export function isDefaultAccessibility(p: AccountAccessibility): boolean {
  return p.text_scale === 1 && BOOLEAN_KEYS.every((k) => !p[k]);
}

const keyOf = (p: AccountAccessibility) => `${p.text_scale}|${BOOLEAN_KEYS.map((k) => (p[k] ? 1 : 0)).join('')}`;
/** What the account is known to hold, as `keyOf`: null until a session has told us. */
let onAccount: string | null = null;

/** Applies the account's choices on this device. Does not save them back. */
export function adoptAccountAccessibility(p: AccountAccessibility): void {
  onAccount = keyOf(p);
  restoreVisionChoices({ textScale: p.text_scale, readingSpacing: p.reading_spacing, highContrast: p.high_contrast, preset: p.vision_preset });
  if (reduceMotionChosen() !== p.reduce_motion) setReduceMotion(p.reduce_motion);
}

/** Records that the account now holds `p` (just saved there), so it is not saved again. */
export function markAccountAccessibility(p: AccountAccessibility): void {
  onAccount = keyOf(p);
}

/**
 * The account's value when a session starts: adopt it, or — the account never saved one — return this
 * device's choices for the caller to save (null when there is nothing worth saving).
 */
export function settleAccountAccessibility(accountValue: unknown): AccountAccessibility | null {
  const fromAccount = parseAccountAccessibility(accountValue);
  if (fromAccount) {
    adoptAccountAccessibility(fromAccount);
    return null;
  }
  const device = deviceAccessibility();
  markAccountAccessibility(device);
  return isDefaultAccessibility(device) ? null : device;
}

/** How long after the member's last change the choices are saved: one write for a run of changes. */
export const SAVE_AFTER_MS = 700;

/**
 * Calls `save` with this device's choices whenever the member changes one of them, once they stop, and only
 * when the result differs from what the account holds. Returns the unsubscriber.
 */
export function onAccessibilityPicked(save: (p: AccountAccessibility) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = subscribeVisionPreferences(() => {
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      const now = deviceAccessibility();
      const key = keyOf(now);
      if (key === onAccount) return;
      onAccount = key;
      save(now);
    }, SAVE_AFTER_MS);
  });
  return () => {
    if (timer !== undefined) clearTimeout(timer);
    stop();
  };
}

/** Test seam: forget what the account was known to hold. */
export function resetAccountAccessibilityForTests(): void {
  onAccount = null;
}
