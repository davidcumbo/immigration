/**
 * AELC Amharic (Ge'ez Fidel) UX locks — glossary, Ethiopic CSS, on-demand chunk.
 * Digits stay Arabic 1–9; never Ge'ez numerals ፩፪፫ in UI strings.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import am from './locales/am';
import { SUPPORTED_LANGUAGES } from './language';

const FIDEL = /[\u1200-\u137F]/;
const GEEZ_NUMERAL = /[፩-፱]/;
const read = (path: string) => readFileSync(path, 'utf8');

/** Mandatory social / feed glossary (african-locale-ux.mdc + patch-amharic-glossary.mjs). */
const SOCIAL_GLOSSARY: Record<string, string> = {
  search: 'ፈልግ',
  notifications: 'ማሳወቂያዎች',
  profile: 'ፕሮፋይል',
  messages: 'መልዕክቶች',
  settings: 'ቅንብሮች',
  like: 'ውደድ',
  comment: 'አስተያየት ስጥ',
  comments: 'አስተያየቶች',
  share: 'አጋራ',
  post: 'ፖስት አድርግ',
  publish: 'ለጥፍ',
  seeMore: 'ተጨማሪ ይመልከቱ',
  writeComment: 'አስተያየት ይጻፉ...',
  commentPlaceholder: 'ኮሜንት ጻፍ...',
  delete: 'አጥፋ',
  edit: 'አርትዕ',
  save: 'አስቀምጥ',
  tryAgain: 'እንደገና ሞክር',
  report: 'ሪፖርት አድርግ',
  followers: 'ተከታዮች',
  following: 'የሚከተሏቸው',
  accompany: 'ተከተል',
  recSuggestedForYou: 'ለእርስዎ የተመረጠ',
  poll: 'ምርጫ',
  justNow: 'አሁን',
};

describe('Amharic AELC Ge\'ez UX', () => {
  it('is registered as an available UI language', () => {
    expect(SUPPORTED_LANGUAGES).toContain('am');
  });

  it('keeps the social glossary in Fidel only', () => {
    for (const [key, want] of Object.entries(SOCIAL_GLOSSARY)) {
      expect(am[key as keyof typeof am], key).toBe(want);
      expect(FIDEL.test(want), `${key} must use Fidel`).toBe(true);
      expect(GEEZ_NUMERAL.test(want), `${key} must not use Ge'ez numerals`).toBe(false);
    }
  });

  it('never uses Ge\'ez numerals in the Amharic dictionary', () => {
    const hits = Object.entries(am).filter(([, value]) => GEEZ_NUMERAL.test(value));
    expect(hits.slice(0, 5)).toEqual([]);
  });

  it('loads as its own on-demand chunk (not on the critical path)', () => {
    const load = read('src/lib/i18n/loadLocale.ts');
    expect(load).toMatch(/am:\s*\(\)\s*=>\s*import\('\.\/locales\/am'\)/);
    expect(load).not.toMatch(/from '\.\/locales\/am'/);
  });

  it('gives Ethiopic chrome a taller Fidel line-height', () => {
    const css = read('src/index.css');
    expect(css).toMatch(/html\[lang='am'\] body/);
    expect(css).toMatch(/html\[lang='am'\] body[\s\S]*?line-height:\s*calc\(1\.5 \* var\(--a11y-leading, 1\)\)/);
    expect(css).toMatch(/html\[lang='am'\] \.ui-row-title/);
  });
});
