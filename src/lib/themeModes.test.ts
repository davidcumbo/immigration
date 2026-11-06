// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { THEMES, THEME_CHROME, applyThemeToDocument, baseTheme, isTheme, nextTheme, storedTheme } from './themeModes';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');

afterEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.mode;
  document.head.innerHTML = '';
});

describe('the four looks', () => {
  it('are dark, light, pink and mono — nothing else', () => {
    expect(THEMES).toEqual(['dark', 'light', 'pink', 'mono']);
    expect(isTheme('pink')).toBe(true);
    expect(isTheme('sepia')).toBe(false);
    expect(isTheme(null)).toBe(false);
  });

  it('Pink rides on the light theme and Preto e branco on the dark one', () => {
    expect(THEMES.map(baseTheme)).toEqual(['dark', 'light', 'light', 'dark']);
  });

  it('puts the base theme, the mode and the browser bar colour on <html>', () => {
    document.head.innerHTML = '<meta name="theme-color" content="#000000">';
    const meta = document.querySelector('meta[name="theme-color"]')!;
    applyThemeToDocument('pink');
    expect(document.documentElement.dataset).toMatchObject({ theme: 'light', mode: 'pink' });
    expect(meta.getAttribute('content')).toBe(THEME_CHROME.pink);
    applyThemeToDocument('mono');
    expect(document.documentElement.dataset).toMatchObject({ theme: 'dark', mode: 'mono' });
    applyThemeToDocument('light');
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.dataset.mode).toBeUndefined();
    expect(meta.getAttribute('content')).toBe(THEME_CHROME.light);
  });

  it('the menu tile goes through all four and back', () => {
    expect([nextTheme('dark'), nextTheme('light'), nextTheme('pink'), nextTheme('mono')]).toEqual(['light', 'pink', 'mono', 'dark']);
  });

  it('remembers the look on this device, dark when there is none or it is unknown', () => {
    expect(storedTheme()).toBe('dark');
    localStorage.setItem('theme', 'pink');
    expect(storedTheme()).toBe('pink');
    localStorage.setItem('theme', 'neon');
    expect(storedTheme()).toBe('dark');
  });
});

describe('public/boot-splash.js paints the same look before the bundle loads', () => {
  const script = read('public/boot-splash.js');
  for (const look of THEMES) {
    it(look, () => {
      localStorage.setItem('theme', look);
      document.head.innerHTML = '<meta name="theme-color" content="#000000">';
      vm.runInNewContext(script, { document, localStorage, window: { matchMedia: () => ({ matches: false }), navigator: {} } });
      const expected = document.createElement('html');
      applyThemeToDocument(look, expected);
      expect(document.documentElement.dataset.theme).toBe(baseTheme(look));
      expect(document.documentElement.dataset.mode).toBe(look === 'pink' || look === 'mono' ? look : undefined);
      expect(document.querySelector('meta[name="theme-color"]')!.getAttribute('content')).toBe(THEME_CHROME[look]);
    });
  }
});

/** WCAG relative luminance and contrast ratio. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
function tokens(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no ${selector} block`);
  const body = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries([...body.matchAll(/(--theme-[\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map((m) => [m[1], m[2]]));
}

describe('every look reads well (src/index.css, WCAG contrast)', () => {
  const css = read('src/index.css');
  const looks: Array<[string, Record<string, string>]> = [
    ['Pink', tokens(css, ':root[data-mode="pink"]')],
    ['high contrast, dark', tokens(css, ':root[data-contrast="high"]')],
    ['high contrast, light', tokens(css, ':root[data-contrast="high"][data-theme="light"]')],
    ['high contrast, Pink', { ...tokens(css, ':root[data-contrast="high"][data-theme="light"]'), ...tokens(css, ':root[data-contrast="high"][data-mode="pink"]') }],
  ];
  for (const [name, t] of looks) {
    it(name, () => {
      const min = name.startsWith('high') ? 7 : 4.5;
      // Words on the canvas and on a card.
      expect(contrast(t['--theme-foreground'], t['--theme-background'])).toBeGreaterThanOrEqual(min);
      expect(contrast(t['--theme-foreground'], t['--theme-surface'])).toBeGreaterThanOrEqual(min);
      expect(contrast(t['--theme-muted-foreground'], t['--theme-surface'])).toBeGreaterThanOrEqual(4.5);
      // Black words on the accent (AGENTS.md), the error red on a card.
      expect(contrast('#000000', t['--theme-accent'])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t['--theme-error'], t['--theme-surface'])).toBeGreaterThanOrEqual(4.5);
      // The accent as a link or icon on a card: 3:1 at least (non-text contrast); the old blue on white is 3.0.
      expect(contrast(t['--theme-accent'], t['--theme-surface'])).toBeGreaterThanOrEqual(3);
    });
  }

  it('Preto e branco has no colour and keeps black words on its accent', () => {
    const mono = read('src/index.css');
    expect(mono).toMatch(/:root\[data-mode="mono"\] \{\s*filter: grayscale\(1\);/);
    const t = tokens(css, ':root[data-mode="mono"]');
    expect(contrast('#000000', t['--theme-accent'])).toBeGreaterThanOrEqual(7);
  });
});
