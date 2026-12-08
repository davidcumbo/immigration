// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://business.immitrip.com/auth/callback?lang=pt#handoff=abc&state=xyz" }
/**
 * Business's language contract — the same as HIMMIH Ads' (src/ads/i18n/language.test.ts): HIMMIH's
 * language is inherited through the sign-in handoff, the account's language is adopted when Business
 * loads, and a language chosen inside Business wins on this device. Kiswahili is one of them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BUSINESS_LANGUAGE_NAMES, BUSINESS_LANGUAGES, forgetCarriedLanguage, peekBusinessLanguage, resolveInitialBusinessLanguage,
  storeAccountLanguage, storeExplicitLanguage,
} from './language';
import { activeBusinessLocale, intlLocaleFor, setActiveBusinessLanguage, t, tn } from './runtime';
import sw from './sw';

function browserLanguages(...languages: string[]) {
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(languages);
  vi.spyOn(window.navigator, 'language', 'get').mockReturnValue(languages[0] ?? '');
}

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('resolveInitialBusinessLanguage', () => {
  it('takes ?lang= from HIMMIH, keeps it for a later direct visit, and lets a newer one replace it', () => {
    browserLanguages('en-GB');
    expect(resolveInitialBusinessLanguage('?lang=pt')).toBe('pt');
    expect(resolveInitialBusinessLanguage('')).toBe('pt');
    expect(resolveInitialBusinessLanguage('?lang=sw')).toBe('sw');
    expect(resolveInitialBusinessLanguage('')).toBe('sw');
  });

  it('a language chosen in Business wins over whatever HIMMIH sends', () => {
    browserLanguages('en-GB');
    storeExplicitLanguage('sw');
    expect(resolveInitialBusinessLanguage('?lang=pt')).toBe('sw');
  });

  it('the account language is stored as inherited: a later handoff can still replace it', () => {
    browserLanguages('en-GB');
    storeAccountLanguage('sw');
    expect(resolveInitialBusinessLanguage('')).toBe('sw');
    expect(resolveInitialBusinessLanguage('?lang=fr')).toBe('fr');
  });

  it('ignores a ?lang= it does not offer and restricts the browser fallback to the languages offered', () => {
    browserLanguages('de-DE', 'sw-TZ');
    expect(resolveInitialBusinessLanguage('?lang=de')).toBe('sw');
    window.localStorage.clear();
    browserLanguages('ja-JP');
    expect(resolveInitialBusinessLanguage('?lang=<script>')).toBe('en');
  });

  it('maps African / Arabic UI tags onto the Business catalogue (device + handoff)', () => {
    browserLanguages('ln-CD', 'de-DE');
    expect(resolveInitialBusinessLanguage('')).toBe('fr');
    window.localStorage.clear();
    browserLanguages('ja-JP');
    expect(resolveInitialBusinessLanguage('?lang=umb')).toBe('pt');
    window.localStorage.clear();
    expect(resolveInitialBusinessLanguage('?lang=zu')).toBe('en');
  });
});

describe('Kiswahili', () => {
  it('is offered in the switcher, named in itself, after the four earlier languages', () => {
    expect(BUSINESS_LANGUAGES).toEqual(['pt', 'en', 'es', 'fr', 'sw']);
    expect(BUSINESS_LANGUAGE_NAMES.sw).toBe('Kiswahili');
  });

  it('is read without being written on a HIMMIH address (the wrong-host page)', () => {
    browserLanguages('sw-KE');
    expect(peekBusinessLanguage()).toBe('sw');
    expect(window.localStorage.getItem('language')).toBeNull();
  });

  it('formats in standard Swahili unless the device names a region for it', () => {
    browserLanguages('en-GB');
    expect(intlLocaleFor('sw')).toBe('sw');
    browserLanguages('sw-KE');
    expect(intlLocaleFor('sw')).toBe('sw-KE');
  });

  it('fills placeholders and formats {count} in the Swahili locale', () => {
    browserLanguages('en-GB');
    setActiveBusinessLanguage('sw', sw);
    expect(activeBusinessLocale()).toBe('sw');
    expect(t('members.since', { date: '6 Novemba 2026' })).toBe('Mwanachama tangu 6 Novemba 2026');
    expect(t('talent.applicationsCount', { count: new Intl.NumberFormat(activeBusinessLocale()).format(1500) })).toBe('Maombi 1,500');
    // No Business key is split by plural yet; tn() still falls back to the key's .other form.
    expect(tn('no.plural.key', 2)).toBe('no.plural.key');
  });
});

describe('forgetCarriedLanguage', () => {
  it('drops ?lang= and keeps the path and the #handoff= fragment the callback still needs', () => {
    forgetCarriedLanguage();
    expect(window.location.pathname).toBe('/auth/callback');
    expect(window.location.search).toBe('');
    expect(window.location.hash).toBe('#handoff=abc&state=xyz');
  });
});
