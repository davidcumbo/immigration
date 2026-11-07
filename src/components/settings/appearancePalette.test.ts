import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Settings › Aparência draws each mode in its own colours (settings.css .appearance-preview--dark /
 * --light). Those must be the theme's colours: this reads both files and compares them, so a change to
 * a theme in src/index.css that the previews do not follow fails here.
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');

function block(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no ${selector} block`);
  return css.slice(start, css.indexOf('}', start));
}
function value(css: string, name: string): string {
  const match = css.match(new RegExp(`${name}:\\s*([^;]+);`));
  if (!match) throw new Error(`no ${name}`);
  return match[1].trim();
}

const PAIRS: Array<[string, string]> = [
  ['--pv-bg', '--theme-background'],
  ['--pv-surface', '--theme-surface'],
  ['--pv-soft', '--theme-surface-2'],
  ['--pv-border', '--theme-border'],
  ['--pv-text', '--theme-foreground'],
  ['--pv-muted', '--theme-muted-foreground'],
];

describe('the appearance previews use the themes\' own colours', () => {
  const index = read('src/index.css');
  const settings = read('src/components/settings/settings.css');

  it('dark preview = the :root (dark) theme', () => {
    const theme = block(index, ':root');
    const preview = block(settings, '.appearance-preview--dark');
    for (const [pv, token] of PAIRS) expect(value(preview, pv).toLowerCase(), pv).toBe(value(theme, token).toLowerCase());
  });

  it('pink preview = the Pink block', () => {
    const theme = block(index, ':root[data-mode="pink"]');
    const preview = block(settings, '.appearance-preview--pink');
    for (const [pv, token] of PAIRS) expect(value(preview, pv), pv).toBe(value(theme, token));
    expect(value(preview, '--pv-accent')).toBe(value(theme, '--theme-accent'));
  });

  it('mono preview = the dark theme, with the grey accent and no colour', () => {
    const dark = block(index, ':root');
    const mono = block(index, ':root[data-mode="mono"]');
    const preview = block(settings, '.appearance-preview--mono');
    for (const [pv, token] of PAIRS) expect(value(preview, pv).toLowerCase(), pv).toBe(value(dark, token).toLowerCase());
    expect(value(preview, '--pv-accent')).toBe(value(mono, '--theme-accent'));
    expect(value(preview, 'filter')).toBe('grayscale(1)');
    expect(value(mono, 'filter')).toBe('grayscale(1)');
  });

  it('light preview = the light theme', () => {
    const theme = block(index, ':root[data-theme="light"]');
    const preview = block(settings, '.appearance-preview--light');
    for (const [pv, token] of PAIRS) expect(value(preview, pv), pv).toBe(value(theme, token));
  });
});
