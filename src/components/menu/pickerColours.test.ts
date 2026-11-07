import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The pickers' colours (control-center.css `--cc-pick-*`): every option is filled with its colour and
 * carries its ink on top, so each pair has to read at AA (4.5:1) or better.
 *
 * The palette rule is split. The THEME's two tokens stay inside AGENTS.md — no red, no yellow/gold.
 * The FIVE LANGUAGE tokens are the owner's own palette, chosen by name on 2026-11-07 ("vermelho,
 * amarelo, verde, azul, vinho"), and that choice overrides the no-red / no-yellow rule for these five
 * circles only: this test asserts they are the named hues and distinct, not that they avoid red.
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
  // The categories and the "+"'s actions are full colour too (the pickers that replaced the accordion and
  // the push-down block, 2026-11-07); the "+"'s share the languages' owner exception.
  const categories = ['infantil', 'primaria', 'secundaria', 'tecnico', 'superior', 'linguas', 'especializada', 'especial', 'adultos'].map((c) => `edu-${c}`);
  const actions = ['create-story', 'create-post', 'create-journey'];
  const tints = ['pt', 'en', 'fr', 'es', 'sw', 'dark', 'light', 'pink', 'mono', ...categories, ...actions];

  it('has one colour and one ink per option: language, theme mode, category, create action', () => {
    for (const t of tints) {
      expect(tokens[t], t).toMatch(/^#[0-9a-f]{6}$/);
      expect(tokens[`${t}-ink`], t).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('reads at AA or better: the ink on its colour', () => {
    for (const t of tints) expect(contrast(tokens[t], tokens[`${t}-ink`]), t).toBeGreaterThanOrEqual(4.5);
  });

  // An unchosen language is its colour mixed 80/20 with black (control-center.css `.cc-pick--solid`).
  it('reads at AA or better on an unchosen language\'s darker shade too', () => {
    const shade = (hex: string) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.8).toString(16).padStart(2, '0')).join('');
    for (const t of ['pt', 'es', 'sw', 'en', 'fr']) expect(contrast(shade(tokens[t]), tokens[`${t}-ink`]), t).toBeGreaterThanOrEqual(4.5);
  });

  it('is black on the light colours (AGENTS.md: lettering on blue is black) and white only on the dark one', () => {
    for (const t of tints) {
      const ink = tokens[`${t}-ink`];
      if (contrast(tokens[t], '#000000') >= 4.5) expect(ink, t).toBe('#000000');
      else expect(ink, t).toBe('#ffffff');
    }
  });

  // Pink is the owner's own look (AGENTS.md: "Pink and Preto e branco are the owner's exceptions"), a raspberry
  // pink, not red; Preto e branco is a neutral grey.
  it('keeps the theme\'s four inside the platform rule: never red, nor yellow or gold', () => {
    for (const t of ['dark', 'light', 'pink', 'mono']) {
      const h = hue(tokens[t]);
      // Red sits either side of 0°; yellow/gold/orange between 25° and 70°.
      expect(h < 0 || (h > 345 ? false : !(h < 15 || (h >= 25 && h <= 70))), `${t}=${tokens[t]} hue ${h.toFixed(0)}`).toBe(true);
    }
  });

  it('keeps the nine categories inside the platform rule, each its own colour', () => {
    for (const t of categories) {
      const h = hue(tokens[t]);
      expect(h > 15 && !(h >= 25 && h <= 70) && h < 345, `${t}=${tokens[t]} hue ${h.toFixed(0)}`).toBe(true);
    }
    expect(new Set(categories.map((t) => tokens[t])).size).toBe(categories.length);
  });

  it('gives the "+"\'s three actions three different colours', () => {
    expect(new Set(actions.map((t) => tokens[t])).size).toBe(3);
  });

  it('gives the languages the owner\'s five hues — red, yellow, green, blue, wine — all different', () => {
    const inRange = (h: number, lo: number, hi: number) => h >= lo && h <= hi;
    const h = Object.fromEntries(['pt', 'es', 'sw', 'en', 'fr'].map((t) => [t, hue(tokens[t])]));
    expect(h.pt < 15 || h.pt > 345, `pt red, hue ${h.pt.toFixed(0)}`).toBe(true);
    expect(inRange(h.es, 40, 60), `es yellow, hue ${h.es.toFixed(0)}`).toBe(true);
    expect(inRange(h.sw, 100, 170), `sw green, hue ${h.sw.toFixed(0)}`).toBe(true);
    expect(inRange(h.en, 190, 230), `en blue, hue ${h.en.toFixed(0)}`).toBe(true);
    expect(inRange(h.fr, 330, 350) && luminance(tokens.fr) < 0.1, `fr wine, hue ${h.fr.toFixed(0)}`).toBe(true);
    const buckets = Object.values(h).map((v) => Math.round(v / 20));
    expect(new Set(buckets).size).toBe(buckets.length);
  });
});
