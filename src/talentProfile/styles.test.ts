import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '../lib/i18n/locales/en';
import es from '../lib/i18n/locales/es';
import fr from '../lib/i18n/locales/fr';
import pt from '../lib/i18n/locales/pt';
import { ACCENTS, TEMPLATE_IDS } from './model';
import { CV_STYLES, OFFERED_STYLES, REGIONS, styleById } from './styles';

const ROOT = process.cwd();
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');

/** The values of a CHECK (column in (...)) in the newest migration that redefines it. */
function checkList(constraint: string): string[] {
  const dir = path.join(ROOT, 'supabase/migrations');
  const files = fs.readdirSync(dir).filter((file) => file.endsWith('.sql')).sort().reverse();
  for (const file of files) {
    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    const match = new RegExp(`add constraint ${constraint} check \\(\\w+ in \\(([^)]*)\\)`).exec(sql);
    if (match) return [...match[1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
  }
  throw new Error(`no migration defines ${constraint}`);
}

describe('CV styles', () => {
  it('offers 15 styles, ten of them African, Africa first', () => {
    expect(OFFERED_STYLES).toHaveLength(15);
    for (const region of REGIONS) expect(OFFERED_STYLES.some((style) => style.region === region), region).toBe(true);
    expect(OFFERED_STYLES[0].region).toBe('africa');
    const count = (region: string) => OFFERED_STYLES.filter((style) => style.region === region).length;
    expect(count('africa')).toBe(10);
    for (const region of REGIONS.filter((r) => r !== 'africa')) expect(count('africa')).toBeGreaterThan(count(region));
    expect(OFFERED_STYLES.map((style) => style.id)).toContain('classic_sidebar');
    expect(new Set(TEMPLATE_IDS).size).toBe(TEMPLATE_IDS.length);
  });

  it('keeps rendering the earlier HIMMIH layouts without offering them', () => {
    for (const id of ['modern', 'minimal', 'executive']) {
      expect(TEMPLATE_IDS).toContain(id);
      expect(styleById(id).id).toBe(id);
      expect(OFFERED_STYLES.some((style) => style.id === id)).toBe(false);
    }
  });

  it('matches the values the database accepts, so every choice saves', () => {
    expect([...TEMPLATE_IDS].sort()).toEqual(checkList('talent_profiles_template_id_check').sort());
    expect([...ACCENTS].sort()).toEqual(checkList('talent_profiles_accent_check').sort());
    for (const style of CV_STYLES) expect(ACCENTS, style.id).toContain(style.accent);
  });

  it('falls back to the default style for an unknown or missing id', () => {
    expect(styleById('no_such_style').id).toBe('classic_sidebar');
    expect(styleById(null).id).toBe('classic_sidebar');
    expect(styleById('af_panfilo').layout).toBe('classic_sidebar');
  });

  it('names and describes every style, region and colour in every language', () => {
    for (const [lang, dict] of Object.entries({ en, pt, es, fr }) as Array<[string, Record<string, string>]>) {
      const keys = [
        'tpTemplateHint', 'tpRegion',
        ...REGIONS.map((region) => `tpRegion_${region}`),
        ...ACCENTS.map((accent) => `tpAccent_${accent}`),
        ...TEMPLATE_IDS.flatMap((id) => [`tpTemplate_${id}`, `tpTemplateDesc_${id}`]),
      ];
      for (const key of keys) expect(dict[key], `${lang}: ${key}`).toBeTruthy();
    }
  });

  it('draws each regional style in plain CSS: no downloads, gradients, yellow or red', () => {
    const css = read('src/talentProfile/cv-styles.css');
    for (const style of CV_STYLES.filter((s) => s.region !== 'himmih')) expect(css, style.id).toContain(`.tp-style--${style.id}`);
    const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(rules).not.toMatch(/gradient|@import|@font-face|url\(\s*["']?(https?:)?\/\//i);
    for (const [, hex] of rules.matchAll(/#([0-9a-f]{6})\b/gi)) {
      const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const light = (max + min) / 2;
      const sat = max === min ? 0 : (max - min) / (1 - Math.abs(2 * light - 1));
      let hue = 0;
      if (max !== min) {
        if (max === r) hue = (60 * ((g - b) / (max - min)) + 360) % 360;
        else if (max === g) hue = 60 * ((b - r) / (max - min)) + 120;
        else hue = 60 * ((r - g) / (max - min)) + 240;
      }
      const vivid = sat > 0.45 && light > 0.3 && light < 0.8;
      expect(vivid && (hue < 15 || hue > 340), `#${hex} reads as red`).toBe(false);
      expect(vivid && hue >= 40 && hue <= 70, `#${hex} reads as yellow or gold`).toBe(false);
    }
  });
});
