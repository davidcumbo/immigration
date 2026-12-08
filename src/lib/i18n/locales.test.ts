// @vitest-environment jsdom
// resolveInitialLanguage reads localStorage and navigator, so this needs a DOM.

import { describe, expect, it } from 'vitest';
import en from './locales/en';
import pt from './locales/pt';
import fr from './locales/fr';
import es from './locales/es';
import sw from './locales/sw';
import ha from './locales/ha';
import ibinda from './locales/ibinda';
import ar from './locales/ar';
import umb from './locales/umb';
import kg from './locales/kg';
import ln from './locales/ln';
import fon from './locales/fon';
import om from './locales/om';
import wo from './locales/wo';
import ff from './locales/ff';
import am from './locales/am';
import so from './locales/so';
import zu from './locales/zu';
import zgh from './locales/zgh';
import { SUPPORTED_LANGUAGES, detectBrowserLanguage, resolveInitialLanguage } from './language';

/**
 * Integrity of the split dictionaries.
 *
 * Splitting one key-major object into four language-major files removed the
 * structural guarantee that every key had every language: previously a missing
 * translation was visible on the same source line as its siblings, and the
 * runtime fell back per key to English. That fallback is now resolved at
 * generation time, which is cheaper — but it means a key added to one locale
 * file and forgotten in another would render as an empty string with no warning.
 * These tests are what replaces the guarantee the old shape gave for free.
 */

const dictionaries = { en, pt, fr, es, sw, ha, ibinda, ar, umb, kg, ln, fon, om, wo, ff, am, so, zu, zgh } as const;

describe('locale dictionaries', () => {
  it('covers every supported language', () => {
    expect(Object.keys(dictionaries).sort()).toEqual([...SUPPORTED_LANGUAGES].sort());
  });

  it('is non-trivially populated', () => {
    // Guards against a codegen regression that emits an empty or truncated file.
    expect(Object.keys(en).length).toBeGreaterThan(3000);
  });

  it('has an identical key set in every language', () => {
    const reference = Object.keys(en).sort();
    for (const [language, dictionary] of Object.entries(dictionaries)) {
      const keys = Object.keys(dictionary).sort();
      const missing = reference.filter((key) => !(key in dictionary));
      const extra = keys.filter((key) => !(key in en));
      expect(missing, `${language} is missing keys`).toEqual([]);
      expect(extra, `${language} has keys absent from en`).toEqual([]);
    }
  });

  it('holds only strings, so t() can never return an object', () => {
    for (const [language, dictionary] of Object.entries(dictionaries)) {
      const nonString = Object.entries(dictionary).find(([, value]) => typeof value !== 'string');
      expect(nonString, `${language} has a non-string value`).toBeUndefined();
    }
  });

  it('keeps a sample of translations distinct per language', () => {
    // Catches a codegen bug that writes the same language into all four files.
    expect(en.expand).toBe('Expand');
    expect(pt.expand).toBe('Expandir');
    expect(fr.expand).toBe('Développer');
    expect(es.expand).toBe('Expandir');
    expect(sw.expand).toBe('Panua');
    expect(am.expand).toBe('አስፋ');
    expect(am.search).toBe('ፈልግ');
    expect(am.tryAgain).toBe('እንደገና ሞክር');
  });
});

describe('language resolution', () => {
  it('falls back to English for an unsupported stored value', () => {
    localStorage.setItem('language', 'de');
    expect(SUPPORTED_LANGUAGES).not.toContain('de' as never);
    // resolveInitialLanguage ignores the unsupported value and detects instead;
    // jsdom reports an English navigator, so this lands on 'en'.
    expect(resolveInitialLanguage()).toBe('en');
    localStorage.removeItem('language');
  });

  it('ignores a removed Tigrinya preference and uses the default language', () => {
    expect(SUPPORTED_LANGUAGES).not.toContain('ti' as never);
    localStorage.setItem('language', 'ti');
    expect(resolveInitialLanguage()).toBe('en');
    localStorage.setItem('language', 'ti-ET');
    expect(resolveInitialLanguage()).toBe('en');
    localStorage.setItem('language', 'ti-ER');
    expect(resolveInitialLanguage()).toBe('en');
    localStorage.removeItem('language');
  });

  it('honours a valid stored preference over detection', () => {
    localStorage.setItem('language', 'pt');
    expect(resolveInitialLanguage()).toBe('pt');
    localStorage.removeItem('language');
  });

  it('detects a supported language from the browser', () => {
    expect(SUPPORTED_LANGUAGES).toContain(detectBrowserLanguage());
  });

  it('maps related device tags onto African registry ids', () => {
    const original = navigator.languages;
    Object.defineProperty(navigator, 'languages', {
      configurable: true,
      get: () => ['fuv-NG', 'en-US'],
    });
    expect(detectBrowserLanguage()).toBe('ff');
    Object.defineProperty(navigator, 'languages', {
      configurable: true,
      get: () => ['tzm-MA'],
    });
    expect(detectBrowserLanguage()).toBe('zgh');
    Object.defineProperty(navigator, 'languages', {
      configurable: true,
      get: () => original,
    });
  });
});

