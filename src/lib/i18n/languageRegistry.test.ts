// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  LANGUAGE_REGISTRY,
  applyDocumentLanguage,
  availableLanguageIds,
  getLanguageEntry,
  isAvailableLanguage,
  languageDirection,
} from './languageRegistry';

describe('languageRegistry', () => {
  it('keeps product languages with complete dictionaries available', () => {
    expect(availableLanguageIds().sort()).toEqual(
      ['am', 'ar', 'en', 'es', 'ff', 'fon', 'fr', 'ha', 'ibinda', 'kg', 'ln', 'om', 'pt', 'so', 'sw', 'ti', 'umb', 'wo', 'zgh', 'zu'].sort(),
    );
  });

  it('marks every registry language available once dictionaries ship', () => {
    for (const entry of LANGUAGE_REGISTRY) {
      expect(entry.availability, entry.id).toBe('available');
      expect(isAvailableLanguage(entry.id)).toBe(true);
    }
  });

  it('keeps Ibinda under the project-specific id', () => {
    expect(getLanguageEntry('ibinda')?.nativeName).toBe('Ibinda');
  });

  it('marks Arabic as rtl and others as ltr', () => {
    expect(languageDirection('ar')).toBe('rtl');
    expect(languageDirection('pt')).toBe('ltr');
    expect(languageDirection('umb')).toBe('ltr');
  });

  it('uses unique ids and native names', () => {
    const ids = LANGUAGE_REGISTRY.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const entry of LANGUAGE_REGISTRY) {
      expect(entry.nativeName.trim().length).toBeGreaterThan(0);
      expect(entry.englishName.trim().length).toBeGreaterThan(0);
    }
  });

  it('applyDocumentLanguage sets lang and dir', () => {
    applyDocumentLanguage('ar');
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.lang).toMatch(/^ar/);
    applyDocumentLanguage('pt');
    expect(document.documentElement.dir).toBe('ltr');
  });
});
