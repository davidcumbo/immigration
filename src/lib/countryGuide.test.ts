import { describe, expect, it } from 'vitest';
import { GEO_COUNTRIES } from './geo/countries.generated';
import { COUNTRY_FACTS } from './geo/countryFacts.generated';
import { COUNTRY_GUIDES } from '../data/countryGuides';
import { COUNTRY_GUIDE_CODES } from '../data/countryGuideCodes';
import {
  BLOCS, capitalName, flagEmoji, countryBlocs, countryFacts, countryGuideText, countryRecommendations, currencyNames,
  languageNames, officialPortals, subregionName,
} from './countryGuide';
import type { GeoLanguage } from './geo/types';

const CODES = GEO_COUNTRIES.map((country) => country.code);
const LANGUAGES: GeoLanguage[] = ['pt', 'en', 'es', 'fr', 'sw'];

describe('Destinos holds the platform\'s ISO countries, and only them', () => {
  it('has facts for every one of the 244 codes and for no other', () => {
    expect(CODES).toHaveLength(244);
    expect(Object.keys(COUNTRY_FACTS).sort()).toEqual([...CODES].sort());
  });

  it('every guide, agreement and neighbour names a code of that list', () => {
    const known = new Set(CODES);
    for (const code of Object.keys(COUNTRY_GUIDES)) expect(known.has(code), code).toBe(true);
    for (const [bloc, members] of Object.entries(BLOCS)) for (const code of members) expect(known.has(code), `${bloc} ${code}`).toBe(true);
    for (const [code, facts] of Object.entries(COUNTRY_FACTS)) for (const neighbour of facts.borders) expect(known.has(neighbour), `${code} ${neighbour}`).toBe(true);
  });

  it('carries real facts: Portugal, Brazil, Japan', () => {
    const pt = countryFacts('pt')!;
    expect(capitalName(pt, 'pt')).toBe('Lisboa');
    expect(capitalName(pt, 'fr')).toBe('Lisbonne');
    expect(pt.callingCode).toBe('+351');
    expect(pt.borders).toEqual(['ES']);
    expect(languageNames(pt, 'pt')).toEqual(['Português']);
    expect(currencyNames(pt, 'en')[0]).toContain('EUR');
    expect(subregionName(pt, 'pt')).toBe('Europa do Sul');
    expect(capitalName(countryFacts('BR')!, 'pt')).toBe('Brasília');
    expect(countryFacts('JP')!.callingCode).toBe('+81');
  });

  it('the list\'s "Guia" badge marks exactly the countries that have a guide', () => {
    expect([...COUNTRY_GUIDE_CODES].sort()).toEqual(Object.keys(COUNTRY_GUIDES).sort());
  });

  it('builds the flag emoji that stands in when the flag image cannot load', () => {
    expect(flagEmoji('pt')).toBe('🇵🇹');
    expect(flagEmoji('AO')).toBe('🇦🇴');
    expect(flagEmoji('../x')).toBe('🌍');
  });

  it('the guide no longer carries invented scores', () => {
    for (const guide of Object.values(COUNTRY_GUIDES)) {
      expect(guide).not.toHaveProperty('successRate');
      expect(guide).not.toHaveProperty('popularity');
      expect(guide).not.toHaveProperty('security');
    }
  });
});

describe('agreements and official sources', () => {
  it('knows the EU, Schengen, CPLP, Mercosur and the Gulf', () => {
    expect(countryBlocs('PT')).toEqual(expect.arrayContaining(['eu', 'eea', 'schengen', 'cplp']));
    expect(countryBlocs('IE')).toContain('eu');
    expect(countryBlocs('IE')).not.toContain('schengen');
    expect(countryBlocs('CH')).toEqual(expect.arrayContaining(['efta', 'schengen']));
    expect(countryBlocs('BR')).toEqual(expect.arrayContaining(['cplp', 'mercosur']));
    expect(countryBlocs('AE')).toEqual(['gcc']);
    expect(countryBlocs('ML')).not.toContain('ecowas');
  });

  it('every portal is an https government site; EU countries also get the EU portal', () => {
    for (const code of CODES) {
      for (const portal of officialPortals(code)) {
        expect(portal.url).toMatch(/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/|$)/);
        expect(portal.label.length).toBeGreaterThan(1);
      }
    }
    expect(officialPortals('PT').map((portal) => portal.url)).toContain('https://immigration-portal.ec.europa.eu');
    expect(officialPortals('CA').map((portal) => portal.url)).not.toContain('https://immigration-portal.ec.europa.eu');
  });
});

describe('recommendations for emigrants', () => {
  it('every country gets complete recommendations in every language, with nothing left unfilled', () => {
    for (const language of LANGUAGES) {
      for (const country of GEO_COUNTRIES) {
        const list = countryRecommendations({ code: country.code, country: country.names[language], facts: countryFacts(country.code)!, language });
        expect(list.length, country.code).toBeGreaterThanOrEqual(8);
        for (const item of list) {
          expect(`${item.title} ${item.body}`, `${language} ${country.code} ${item.id}`).not.toMatch(/\{\w+\}|undefined|null/);
        }
      }
    }
  });

  it('fits the country: no visa talk for free movement, a language to learn where it differs', () => {
    const portugal = countryRecommendations({ code: 'PT', country: 'Portugal', facts: countryFacts('PT')!, language: 'pt' });
    expect(portugal.map((item) => item.id)).toEqual(expect.arrayContaining(['visaFree', 'languageShared']));
    const japan = countryRecommendations({ code: 'JP', country: 'Japão', facts: countryFacts('JP')!, language: 'pt' });
    expect(japan.map((item) => item.id)).toContain('visa');
    expect(japan.find((item) => item.id === 'language')!.title).toBe('Comece a aprender japonês');
    expect(japan.find((item) => item.id === 'phone')!.body).toContain('+81');
    const insured = countryRecommendations({ code: 'PT', country: 'Portugal', facts: countryFacts('PT')!, language: 'pt', needsInsurance: false });
    expect(insured.map((item) => item.id)).not.toContain('health');
  });

  it('the page\'s words exist in all four languages', () => {
    const reference = Object.keys(countryGuideText('pt')).sort();
    for (const language of LANGUAGES) expect(Object.keys(countryGuideText(language)).sort()).toEqual(reference);
  });
});
