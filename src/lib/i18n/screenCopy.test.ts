import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';
import en from './locales/en';
import pt from './locales/pt';
import fr from './locales/fr';
import es from './locales/es';

/**
 * The screens whose copy was moved out of the code and into the four dictionaries (the Dating & Friends page and
 * the Painel de Viagem / Turismo area). Before, they wrote Portuguese or an English/Portuguese pair inline, so a
 * Spanish or French member read English or Portuguese. These pin the three ways that goes wrong again: an inline
 * bilingual helper, a key the page asks for that no dictionary holds, and a translation that dropped a placeholder.
 */
const SCREENS = [
  'src/pages/RelationshipsPage.tsx',
  'src/pages/MyJourneyPage.tsx',
  'src/components/journey/JourneyPrepTab.tsx',
  'src/components/journey/JourneyProgramsTab.tsx',
  'src/components/journey/JourneyDocumentParts.tsx',
  'src/components/TurismoJourneyEditor.tsx',
  'src/components/TurismoJourneyList.tsx',
  'src/components/TurismoJourneyMap.tsx',
  'src/components/TurismoJourneyFeedCard.tsx',
  'src/components/TurismoFeedCard.tsx',
  'src/components/JourneyShareModal.tsx',
  'src/pages/SearchPage.tsx',
];

/** Files that name keys without calling t() on a literal: the maps from a stored value, or a number, to its key. */
const KEY_MAPS = [
  'src/components/journey/journeyOptions.ts',
  'src/types/turismo.ts',
];

const dictionaries = { pt, en, es, fr } as const;
const placeholders = (text: string) => [...text.matchAll(/\{([a-zA-Z]+)\}/g)].map((match) => match[1]).sort();

/** Every key the file asks the dictionary for: `t('key')` calls, and the quoted keys of this work's own families. */
const keysUsedBy = (file: string, source: string) => {
  const called = [...source.matchAll(/\bt\(\s*['"]([A-Za-z][A-Za-z0-9_]*)['"]\s*\)/g)].map((match) => match[1]);
  const mapped = file.endsWith('journeyOptions.ts')
    ? [...source.matchAll(/:\s*'([A-Za-z][A-Za-z0-9]*)',/g)].map((match) => match[1])
    : [...source.matchAll(/['"]((?:rel|jny)[A-Z][A-Za-z0-9]*)['"]/g)].map((match) => match[1]);
  return [...new Set([...called, ...mapped])];
};

describe('screens that read their copy from the dictionaries', () => {
  it.each(SCREENS)('%s has no inline bilingual helper', (file) => {
    const source = readSource(file);
    expect(source).not.toMatch(/language === 'pt'/);
    expect(source).not.toMatch(/\bconst tr = /);
    expect(source).not.toMatch(/\bpt \? ['"`]/);
  });

  it.each([...SCREENS, ...KEY_MAPS])('%s asks only for keys every language holds', (file) => {
    const keys = keysUsedBy(file, readSource(file));
    for (const [language, dictionary] of Object.entries(dictionaries)) {
      const missing = keys.filter((key) => !dictionary[key]);
      expect(missing, `${language} has no text for`).toEqual([]);
    }
  });

  it.each([...SCREENS, ...KEY_MAPS])('%s: every translation keeps the placeholders the Portuguese has', (file) => {
    const keys = keysUsedBy(file, readSource(file));
    for (const key of keys) {
      for (const [language, dictionary] of Object.entries(dictionaries)) {
        expect(placeholders(dictionary[key]), `${language}.${key}`).toEqual(placeholders(pt[key]));
      }
    }
  });
});
