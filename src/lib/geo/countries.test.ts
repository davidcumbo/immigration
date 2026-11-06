import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';
import { GEO_COUNTRIES } from './countries.generated';
import {
  GEO_CONTINENTS, continentFromStoredName, countriesOf, countryByCode, countryCodeByName, countryName, geoLanguage,
} from './countries';

describe('the ISO code of a country known by its name (the bridge from a place stored by name)', () => {
  it('finds the code from the name in any of the four languages, ignoring case and accents', () => {
    expect(countryCodeByName('Portugal')).toBe('PT');
    expect(countryCodeByName('portugal')).toBe('PT');
    expect(countryCodeByName('Espanha')).toBe('ES');
    expect(countryCodeByName('Spain')).toBe('ES');
    expect(countryCodeByName('Espagne')).toBe('ES');
    expect(countryCodeByName('Brasil')).toBe('BR');
  });

  it('resolves every country the platform stores by its Portuguese name, and nothing else', () => {
    for (const [code, name] of Object.entries(PLATFORM_NAMES)) expect(countryCodeByName(name)).toBe(code);
    expect(countryCodeByName('Atlantida')).toBeNull();
    expect(countryCodeByName('')).toBeNull();
    expect(countryCodeByName(null)).toBeNull();
    expect(countryCodeByName(undefined)).toBeNull();
  });
});

const MIGRATION = readSource('supabase/migrations/20261009210000_geo_reference.sql');
const PLATFORM_NAMES = JSON.parse(readSource('supabase/seed/countries_platform_names.json')) as Record<string, string>;

describe('the country list', () => {
  it('is every inhabited country, once, on one of the platform\'s five continents', () => {
    expect(GEO_COUNTRIES.length).toBe(244);
    expect(new Set(GEO_COUNTRIES.map((c) => c.code)).size).toBe(GEO_COUNTRIES.length);
    for (const continent of GEO_CONTINENTS) expect(countriesOf(continent, 'pt').length).toBeGreaterThan(20);
    expect(GEO_COUNTRIES.every((c) => c.continent !== null)).toBe(true);
  });

  it('offers no code the database would refuse: every one is in the migration that seeds it', () => {
    // The profile trigger raises country_code_unknown for a code public.path_country_codes lacks.
    for (const country of GEO_COUNTRIES) expect(MIGRATION).toContain(`('${country.code}', `);
  });

  it('keeps exactly the names the platform already stores, so a profile and the list never disagree', () => {
    for (const [code, name] of Object.entries(PLATFORM_NAMES)) {
      expect(countryName(code, 'pt')).toBe(name);
    }
    expect(countryName('CD', 'pt')).toBe('República Democrática do Congo');
    expect(countryName('QA', 'pt')).toBe('Qatar');
  });

  it('names a country in the reader\'s language', () => {
    expect(countryName('DE', 'pt')).toBe('Alemanha');
    expect(countryName('DE', 'en')).toBe('Germany');
    expect(countryName('DE', 'es')).toBe('Alemania');
    expect(countryName('DE', 'fr')).toBe('Allemagne');
    expect(countryName('HK', 'en')).toBe('Hong Kong');
    expect(countryName('ZZ', 'pt')).toBe('');
  });

  it('has no two countries under one name in any language', () => {
    for (const language of ['pt', 'en', 'es', 'fr', 'sw'] as const) {
      const names = GEO_COUNTRIES.map((c) => c.names[language].toLowerCase());
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it('sorts a continent alphabetically in the reader\'s language', () => {
    const europe = countriesOf('europe', 'pt').map((c) => c.names.pt);
    expect(europe).toEqual([...europe].sort((a, b) => a.localeCompare(b, 'pt')));
    expect(countriesOf(null, 'pt')).toEqual([]);
  });

  it('reads the continent names profiles stored before codes', () => {
    expect(continentFromStoredName('Europa')).toBe('europe');
    expect(continentFromStoredName('África')).toBe('africa');
    expect(continentFromStoredName('Antártida')).toBeNull();
    expect(continentFromStoredName('')).toBeNull();
  });

  it('maps the UI language to one the list carries', () => {
    expect(geoLanguage('pt-BR')).toBe('pt');
    expect(geoLanguage('en')).toBe('en');
    expect(geoLanguage('it')).toBe('pt');
    expect(geoLanguage('sw')).toBe('sw');
    expect(countryName('PT', 'sw')).toBe('Ureno');
    expect(countryName('CD', 'sw')).toBe('Jamhuri ya Kidemokrasia ya Kongo');
    expect(countryByCode('AO')?.continent).toBe('africa');
  });
});
