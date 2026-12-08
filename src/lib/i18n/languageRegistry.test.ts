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
      ['ar', 'en', 'es', 'fr', 'ha', 'ibinda', 'pt', 'sw', 'umb'].sort(),
    );
  });

  it('keeps remaining African locales planned until their dictionaries ship', () => {
    for (const id of ['kg', 'ln', 'fon', 'om', 'ti', 'so', 'zu', 'wo', 'ff', 'zgh']) {
      const entry = getLanguageEntry(id);
      expect(entry, id).toBeTruthy();
      expect(entry!.availability).not.toBe('available');
      expect(isAvailableLanguage(id)).toBe(false);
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
