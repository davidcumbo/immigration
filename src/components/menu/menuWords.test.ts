import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const channel = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/**
 * The menu's quiet words (control-center.css `--cc-text-dim`): the Sair tile (`.cc-quiet`), the
 * subtitles and the chevrons. In daylight they are the ink at a lower opacity over the light glass;
 * measured on the glass in Claro and Pink (the modal audit, 2026-11-07) the old 0.64 left "Sair" at
 * 3.8:1 and 3.6:1. They must stay at AA, and in high contrast they are not dimmed at all.
 */
const css = readFileSync(new URL('./control-center.css', import.meta.url), 'utf8');

const block = (selector: string) => {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no ${selector} block`);
  return css.slice(start, css.indexOf('}', start));
};
const over = (rgba: string, ground: string) => {
  const m = rgba.match(/rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/);
  if (!m) throw new Error(`not rgba: ${rgba}`);
  const a = Number(m[4]);
  return '#' + [1, 2, 3].map((i, k) => Math.round(Number(m[i]) * a + parseInt(ground.slice(1 + k * 2, 3 + k * 2), 16) * (1 - a))
    .toString(16).padStart(2, '0')).join('');
};

describe('the menu\'s quiet words', () => {
  it('read at AA on the light glass in Claro and in Pink', () => {
    const dim = block(':root[data-theme="light"]').match(/--cc-text-dim:\s*(rgba\([^)]+\))/)?.[1];
    expect(dim).toBeTruthy();
    // The light tile over a grey page, and over Pink's rose canvas: the darkest grounds it sits on.
    for (const ground of ['#e9e9ee', '#f3dde8', '#f4f4f6']) {
      expect(contrast(over(dim!, ground), ground), ground).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('are the full ink in high contrast, in both themes', () => {
    expect(css).toMatch(/:root\[data-contrast="high"\],\s*:root\[data-contrast="high"\]\[data-theme="light"\] \{\s*--cc-text-dim: var\(--cc-text\);/);
  });
});
