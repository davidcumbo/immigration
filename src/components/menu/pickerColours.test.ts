import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The pickers' colours (control-center.css `--cc-pick-*`): every option is filled with its colour when
 * chosen and carries its ink on top, so each pair has to read at AA (4.5:1) or better; and the palette
 * stays inside AGENTS.md — no red, no yellow/gold.
 */
const css = readFileSync(new URL('./control-center.css', import.meta.url), 'utf8');
const tokens = Object.fromEntries([...css.matchAll(/--cc-pick-([a-z-]+):\s*(#[0-9a-f]{6});/gi)].map((m) => [m[1], m[2].toLowerCase()]));

const channel = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const hue = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d === 0) return -1;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return ((h * 60) + 360) % 360;
};

describe('the pickers\' colours', () => {
  const tints = ['pt', 'en', 'fr', 'es', 'sw', 'dark', 'light'];

  it('has one colour and one ink per language and per theme mode', () => {
    for (const t of tints) {
      expect(tokens[t], t).toMatch(/^#[0-9a-f]{6}$/);
      expect(tokens[`${t}-ink`], t).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('reads at AA or better: the ink on its colour', () => {
    for (const t of tints) expect(contrast(tokens[t], tokens[`${t}-ink`]), t).toBeGreaterThanOrEqual(4.5);
  });

  it('is black on the light colours (AGENTS.md: lettering on blue is black) and white only on the dark one', () => {
    for (const t of tints) {
      const ink = tokens[`${t}-ink`];
      if (contrast(tokens[t], '#000000') >= 4.5) expect(ink, t).toBe('#000000');
      else expect(ink, t).toBe('#ffffff');
    }
  });

  it('is never red, nor yellow or gold, and the languages are all different', () => {
    for (const t of tints) {
      const h = hue(tokens[t]);
      // Red sits either side of 0°; yellow/gold/orange between 25° and 70°.
      expect(h < 0 || h > 345 || h < 345 && !(h < 15 || (h >= 25 && h <= 70)), `${t}=${tokens[t]} hue ${h.toFixed(0)}`).toBe(true);
    }
    const langs = ['pt', 'en', 'fr', 'es', 'sw'].map((t) => Math.round(hue(tokens[t]) / 20));
    expect(new Set(langs).size).toBe(langs.length);
  });
});
