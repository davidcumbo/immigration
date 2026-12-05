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

describe('words in the accent read on every look (--theme-accent-text)', () => {
  const css = read('src/index.css');
  // Every custom property of a block, with one level of var() resolved against the dark :root block.
  const block = (selector: string): Record<string, string> => {
    const start = css.indexOf(`${selector} {`);
    if (start < 0) throw new Error(`no ${selector} block`);
    const body = css.slice(start, css.indexOf('}', start));
    return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  };
  const root = block(':root');
  const resolve = (t: Record<string, string>) => Object.fromEntries(Object.entries(t).map(([key, value]) => {
    const ref = value.match(/^var\((--[\w-]+)\)$/);
    return [key, ref ? (t[ref[1]] ?? root[ref[1]] ?? value) : value];
  }));
  const HC = ':root[data-contrast="high"]';
  const dark = { ...root };
  const light = { ...dark, ...block(':root[data-theme="light"]') };
  const pink = { ...light, ...block(':root[data-mode="pink"]') };
  const mono = { ...dark, ...block(':root[data-mode="mono"]') };
  const looks: Array<[string, Record<string, string>, number]> = [
    ['Escuro', resolve(dark), 4.5],
    ['Claro', resolve(light), 4.5],
    ['Pink', resolve(pink), 4.5],
    ['Preto e branco', resolve(mono), 4.5],
    ['high contrast, dark', resolve({ ...dark, ...block(HC) }), 7],
    ['high contrast, light', resolve({ ...light, ...block(HC), ...block(`${HC}[data-theme="light"]`) }), 7],
    ['high contrast, Pink', resolve({ ...pink, ...block(HC), ...block(`${HC}[data-theme="light"]`), ...block(`${HC}[data-mode="pink"]`) }), 7],
    ['high contrast, Preto e branco', resolve({ ...mono, ...block(HC), ...block(`${HC}[data-mode="mono"]`) }), 7],
  ];
  for (const [name, t, min] of looks) {
    it(name, () => {
      const text = t['--theme-accent-text'];
      expect(text, `${name} --theme-accent-text`).toMatch(/^#[0-9a-fA-F]{6}$/);
      // A link, "Ver tudo", a chosen tab's name: on the canvas and a card (AAA in high contrast), and on a grey chip.
      expect(contrast(text, t['--theme-background'])).toBeGreaterThanOrEqual(min);
      expect(contrast(text, t['--theme-surface'])).toBeGreaterThanOrEqual(min);
      expect(contrast(text, t['--theme-surface-2'])).toBeGreaterThanOrEqual(4.5);
      // Hovered.
      expect(contrast(t['--theme-accent-text-hover'], t['--theme-background'])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t['--theme-accent-text-hover'], t['--theme-surface'])).toBeGreaterThanOrEqual(4.5);
      // Grounds that are black in every look (Shorts, the camera, dark glass, the journey's share card)
      // take --theme-accent-on-dark: on black, near-black, a dark card and dark glass, and on a chip of
      // its own 15% tint over the share card's #0a0b0e (journey.css `.journey-card-badge`).
      const onDark = t['--theme-accent-on-dark'];
      expect(onDark, `${name} --theme-accent-on-dark`).toMatch(/^#[0-9a-fA-F]{6}$/);
      for (const ground of ['#000000', '#050506', '#0a0a0b', '#161618', mix('#0a0b0e', onDark, 0.15)]) {
        expect(contrast(onDark, ground), `${name} on ${ground}`).toBeGreaterThanOrEqual(min);
      }
    });
  }

  it('`text-accent` and every variant of it read the words token; fills keep the accent', () => {
    expect(css).toContain('--color-accent: var(--theme-accent);');
    expect(css).toContain('--text-color-accent: var(--theme-accent-text);');
    expect(css).toContain('--text-color-accent-hover: var(--theme-accent-text-hover);');
    const surface = read('src/components/ui/surface.css');
    expect(surface).toMatch(/body :is\(\.ui-liquid--dark, \[data-liquid="dark"\], \[data-always-dark\]\) \{[^}]*--text-color-accent: var\(--theme-accent-on-dark\);/);
    expect(surface).toMatch(/body :is\(\.ui-liquid--dark, \[data-liquid="dark"\], \[data-always-dark\]\) \{[^}]*--color-accent-text: var\(--theme-accent-on-dark\);/);
  });
});

/** `color-mix(in srgb, a, b p)`: each channel mixed in the encoded sRGB values. */
function mix(a: string, b: string, p: number): string {
  return '#' + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - p) + parseInt(b.slice(i, i + 2), 16) * p)
    .toString(16).padStart(2, '0')).join('');
}

describe('high contrast keeps words off translucent and line-coloured fills', () => {
  const css = read('src/index.css');
  const HC = ':root[data-contrast="high"]';
  const looks: Array<[string, Record<string, string>]> = [
    ['dark', tokens(css, HC)],
    ['light', { ...tokens(css, HC), ...tokens(css, `${HC}[data-theme="light"]`) }],
    ['Pink', { ...tokens(css, HC), ...tokens(css, `${HC}[data-theme="light"]`), ...tokens(css, `${HC}[data-mode="pink"]`) }],
  ];

  it('a hover fill is the raised card tone a step stronger, never the strong border', () => {
    expect(css).toContain(`${HC} body .hover\\:bg-border:hover {`);
    expect(css).toContain('background-color: color-mix(in srgb, var(--color-surface-2), var(--color-foreground) 12%);');
    for (const [name, t] of looks) {
      const fill = mix(t['--theme-surface-2'], t['--theme-foreground'], 0.12);
      expect(contrast(t['--theme-foreground'], fill), name).toBeGreaterThanOrEqual(7);
      expect(contrast(t['--theme-muted-foreground'], fill), name).toBeGreaterThanOrEqual(4.5);
      // What it replaces: words on the border itself are under AA in every high-contrast look.
      expect(contrast(t['--theme-foreground'], t['--theme-border']), name).toBeLessThan(4.5);
    }
  });

  it('a dialog is solid glass, as every other glass is in high contrast', () => {
    expect(css).toMatch(/:root\[data-contrast="high"\] body \.ui-liquid-dialog \{\s*background: var\(--lg-solid\);\s*-webkit-backdrop-filter: none;\s*backdrop-filter: none;/);
    const surface = read('src/components/ui/surface.css');
    const solids = [...surface.matchAll(/--lg-solid: rgba\((\d+), (\d+), (\d+), ([\d.]+)\);/g)].map((m) => m.slice(1).map(Number));
    // Dark theme, light theme, and the always-dark media/frost panel override.
    expect(solids).toHaveLength(3);
    const composite = ([r, g, b, a]: number[], under: number) =>
      '#' + [r, g, b].map((c) => Math.round(c * a + under * (1 - a)).toString(16).padStart(2, '0')).join('');
    const dark = composite(solids[0], 0);
    const light = composite(solids[1], 255);
    const frostDark = composite(solids[2], 0);
    expect(contrast(looks[0][1]['--theme-foreground'], dark)).toBeGreaterThanOrEqual(7);
    expect(contrast(looks[1][1]['--theme-foreground'], light)).toBeGreaterThanOrEqual(7);
    expect(contrast(looks[2][1]['--theme-foreground'], light)).toBeGreaterThanOrEqual(7);
    expect(contrast(looks[0][1]['--theme-foreground'], frostDark)).toBeGreaterThanOrEqual(7);
  });
});
