// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://ads.immitrip.com/auth/callback?lang=pt#handoff=abc&state=xyz" }
/**
 * The language contract agreed with the owner: HIMMIH's language is inherited through the
 * sign-in handoff, and a language chosen inside Ads always wins over it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildHandoffDestination, parseHandoffFragment } from '../../lib/adsHandoff';
import {
  forgetCarriedLanguage, resolveInitialAdsLanguage, storeExplicitLanguage,
} from './language';
import { activeAdsLocale, setActiveAdsLanguage, t, tn } from './runtime';
import en from './en';
import fr from './fr';
import pt from './pt';

function browserLanguages(...languages: string[]) {
  vi.spyOn(window.navigator, 'languages', 'get').mockReturnValue(languages);
  vi.spyOn(window.navigator, 'language', 'get').mockReturnValue(languages[0] ?? '');
}

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('resolveInitialAdsLanguage', () => {
  it('takes ?lang= from HIMMIH when the advertiser has not chosen a language in Ads', () => {
    browserLanguages('en-GB');
    expect(resolveInitialAdsLanguage('?lang=pt')).toBe('pt');
  });

  it('keeps an inherited language for a later direct visit, and a newer ?lang= replaces it', () => {
    browserLanguages('en-GB');
    resolveInitialAdsLanguage('?lang=es');
    expect(resolveInitialAdsLanguage('')).toBe('es');
    expect(resolveInitialAdsLanguage('?lang=fr')).toBe('fr');
    expect(resolveInitialAdsLanguage('')).toBe('fr');
  });

  it('a language chosen in Ads wins over whatever HIMMIH sends', () => {
    browserLanguages('en-GB');
    storeExplicitLanguage('fr');
    expect(resolveInitialAdsLanguage('?lang=pt')).toBe('fr');
    expect(resolveInitialAdsLanguage('')).toBe('fr');
  });

  it('ignores a ?lang= outside the four offered and falls back to the browser', () => {
    browserLanguages('es-MX', 'en');
    expect(resolveInitialAdsLanguage('?lang=de')).toBe('es');
    expect(resolveInitialAdsLanguage('?lang=<script>')).toBe('es');
  });

  it('restricts the browser fallback to the four offered languages', () => {
    browserLanguages('de-DE', 'fr-CA');
    expect(resolveInitialAdsLanguage('')).toBe('fr');
    browserLanguages('ja-JP');
    expect(resolveInitialAdsLanguage('')).toBe('en');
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

describe('buildHandoffDestination (HIMMIH side)', () => {
  const code = 'A'.repeat(43);
  const state = 'B'.repeat(22);

  it('adds ?lang= and leaves a fragment the Ads callback still parses', () => {
    const destination = buildHandoffDestination('https://ads.immitrip.com/auth/callback', code, state, 'pt');
    const url = new URL(destination);
    expect(url.origin).toBe('https://ads.immitrip.com');
    expect(url.pathname).toBe('/auth/callback');
    expect(url.searchParams.get('lang')).toBe('pt');
    expect(parseHandoffFragment(url.hash)).toEqual({ code, state });
  });

  it('keeps a query the Worker already put on the callback', () => {
    const url = new URL(buildHandoffDestination('https://ads.immitrip.com/auth/callback?v=2', code, state, 'fr'));
    expect(url.searchParams.get('v')).toBe('2');
    expect(url.searchParams.get('lang')).toBe('fr');
  });

  it('throws on an unparseable callback, which the page reports as a failed handoff', () => {
    expect(() => buildHandoffDestination('not a url', code, state, 'en')).toThrow();
  });
});

describe('runtime t / tn', () => {
  it('interpolates {placeholders} and leaves an unknown one visible', () => {
    setActiveAdsLanguage('en', en);
    expect(t('common.remove', { name: 'Ana' })).toBe('Remove Ana');
    expect(t('common.remove')).toBe('Remove {name}');
  });

  it('returns the key itself for a key no dictionary has', () => {
    setActiveAdsLanguage('en', en);
    expect(t('no.such.key')).toBe('no.such.key');
  });

  it('picks plural forms with Intl.PluralRules — French puts 0 in "one", English does not', () => {
    setActiveAdsLanguage('en', en);
    expect(tn('creatives.count', 0)).toBe('0 creatives');
    expect(tn('creatives.count', 1)).toBe('1 creative');
    setActiveAdsLanguage('fr', fr);
    expect(tn('creatives.count', 0)).toBe('0 création');
    expect(tn('creatives.count', 2)).toBe('2 créations');
  });

  it('formats {count} with the active locale', () => {
    browserLanguages('pt-PT');
    setActiveAdsLanguage('pt', pt);
    expect(activeAdsLocale()).toBe('pt-PT');
    expect(tn('creatives.count', 1500)).toBe(`${new Intl.NumberFormat('pt-PT').format(1500)} criativos`);
  });
});
