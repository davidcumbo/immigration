import { describe, expect, it } from 'vitest';
import { COUNTRY_GUIDES } from '../data/countryGuides';
import { guideWord, loadGuideWords } from './countryGuideWords';
import type { GeoLanguage } from './geo/types';

const texts = new Set<string>();
const walk = (value: unknown): void => {
  if (typeof value === 'string') texts.add(value);
  else if (Array.isArray(value)) value.forEach(walk);
  else if (value && typeof value === 'object') Object.values(value).forEach(walk);
};
walk(COUNTRY_GUIDES);

/** A text worth translating: it has a word that is not a currency code or a visa/permit code. */
const hasWords = (text: string): boolean =>
  /[A-Za-zÀ-ÿ]{3,}/.test(text.replace(/\b(?:CHF|CAD|AUD|NZD|AED|SGD|SEK|NOK|DKK|PLN|QAR|SAR|MM2H)\b/g, ''));

describe('the practical guides in every language', () => {
  for (const language of ['en', 'fr', 'es', 'sw'] as GeoLanguage[]) {
    it(`${language}: every text with words has its translation, and nothing else is in the dictionary`, async () => {
      const words = await loadGuideWords(language);
      const missing = [...texts].filter((text) => hasWords(text) && !(text in words));
      expect(missing).toEqual([]);
      for (const key of Object.keys(words)) expect(texts.has(key), key).toBe(true);
      for (const value of Object.values(words)) expect(value.trim()).toBe(value);
    });
  }

  it('shows the Portuguese text for Portuguese, and a text as written when it has no translation', async () => {
    expect(await loadGuideWords('pt')).toEqual({});
    expect(guideWord(null, 'Visto D7')).toBe('Visto D7');
    const sw = await loadGuideWords('sw');
    expect(guideWord(sw, 'Visto D7')).toBe('Viza ya D7');
    expect(guideWord(sw, '€800 - €1.200')).toBe('€800 - €1,200');
    expect(guideWord(sw, 'H1-B')).toBe('H1-B');
    const en = await loadGuideWords('en');
    expect(guideWord(en, '€700 - €1.100 (T1)')).toBe('€700 - €1,100 (1-bedroom)');
    expect(guideWord(en, 'TI')).toBe('IT');
  });
});
