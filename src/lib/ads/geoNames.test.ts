import { describe, expect, it } from 'vitest';
import { countriesInText, countryCodeFromText, languageCodeFromText, normalizePlaceName } from './geoNames';

/**
 * The bridge between what people typed in their profile and journey and the ISO codes advertisers
 * target. The values asserted below are the ones measured in production on 2026-10-03.
 */

describe('countryCodeFromText', () => {
  it('reads the free-text countries actually stored in profiles and journeys', () => {
    expect(countryCodeFromText('Portugal')).toBe('PT');
    expect(countryCodeFromText('Usa')).toBe('US');
    expect(countryCodeFromText('França')).toBe('FR');
    expect(countryCodeFromText('Brasil')).toBe('BR');
    expect(countryCodeFromText('Angola')).toBe('AO');
    expect(countryCodeFromText('Namíbia')).toBe('NA');
    expect(countryCodeFromText('Estados Unidos')).toBe('US');
    expect(countryCodeFromText('Colômbia')).toBe('CO');
    expect(countryCodeFromText('Egito')).toBe('EG');
  });

  it('is indifferent to case, accents, articles and punctuation', () => {
    expect(countryCodeFromText('  os estados-unidos ')).toBe('US');
    expect(countryCodeFromText('FRANCA')).toBe('FR');
    expect(countryCodeFromText('Le Portugal')).toBe('PT');
  });

  it('understands every app language and the usual synonyms', () => {
    expect(countryCodeFromText('Germany')).toBe('DE');
    expect(countryCodeFromText('Alemania')).toBe('DE');
    expect(countryCodeFromText('Allemagne')).toBe('DE');
    expect(countryCodeFromText('Reino Unido')).toBe('GB');
    expect(countryCodeFromText('UK')).toBe('GB');
    expect(countryCodeFromText('Holanda')).toBe('NL');
    expect(countryCodeFromText('Cabo Verde')).toBe('CV');
    expect(countryCodeFromText('Moçambique')).toBe('MZ');
    expect(countryCodeFromText('EUA')).toBe('US');
  });

  it('accepts a real ISO code and nothing that only looks like one', () => {
    expect(countryCodeFromText('pt')).toBe('PT');
    expect(countryCodeFromText('XX')).toBeNull();
  });

  it('answers null rather than guessing', () => {
    expect(countryCodeFromText('')).toBeNull();
    expect(countryCodeFromText('   ')).toBeNull();
    expect(countryCodeFromText('Lisboa')).toBeNull();
    expect(countryCodeFromText('somewhere nice')).toBeNull();
    expect(countryCodeFromText(null)).toBeNull();
    expect(countryCodeFromText(42)).toBeNull();
    expect(countryCodeFromText('x'.repeat(200))).toBeNull();
  });
});

describe('languageCodeFromText', () => {
  it('reads the Portuguese language names stored in spoken_languages', () => {
    expect(languageCodeFromText('Português')).toBe('pt');
    expect(languageCodeFromText('Inglês')).toBe('en');
    expect(languageCodeFromText('Espanhol')).toBe('es');
    expect(languageCodeFromText('Francês')).toBe('fr');
    expect(languageCodeFromText('Mandarim')).toBe('zh');
    expect(languageCodeFromText('Árabe')).toBe('ar');
  });

  it('accepts codes and locale tags, as the app and the profile store them', () => {
    expect(languageCodeFromText('pt')).toBe('pt');
    expect(languageCodeFromText('pt-BR')).toBe('pt');
    expect(languageCodeFromText('en_US')).toBe('en');
    expect(languageCodeFromText('FR')).toBe('fr');
  });

  it('only answers languages advertisers can target', () => {
    expect(languageCodeFromText('Klingon')).toBeNull();
    expect(languageCodeFromText('')).toBeNull();
    expect(languageCodeFromText(undefined)).toBeNull();
  });
});

describe('normalizePlaceName', () => {
  it('folds accents, case, punctuation and a leading article into one key', () => {
    expect(normalizePlaceName('Os Estados-Unidos!')).toBe('estados unidos');
    expect(normalizePlaceName("L'Équateur")).toBe('equateur');
  });
});

describe('countriesInText', () => {
  it('finds the countries a sentence names, in any of the four languages, each once', () => {
    expect(countriesInText('Visto de estudante para Portugal')).toEqual(['PT']);
    expect(countriesInText('Study in Spain or in España?')).toEqual(['ES']);
    expect(countriesInText('trabalhar nos Estados Unidos e no Reino Unido')).toEqual(['US', 'GB']);
    expect(countriesInText('visa uk')).toEqual(['GB']);
    expect(countriesInText('Étudier en France')).toEqual(['FR']);
  });

  it('lets the longest name win where names overlap', () => {
    expect(countriesInText('Bolsas na Guiné-Bissau')).toEqual(['GW']);
    expect(countriesInText('Vida na África do Sul')).toEqual(['ZA']);
  });

  it('never reads an everyday word, a person, a city or a bare code as a country', () => {
    expect(countriesInText('reunião de pais na escola')).toEqual([]);
    expect(countriesInText('receita de peru assado')).toEqual([]);
    expect(countriesInText("un verre d'eau")).toEqual([]);
    expect(countriesInText('Israel Santos, Salvador da Bahia')).toEqual([]);
    expect(countriesInText('tell us what is in it, de es pt')).toEqual([]);
    expect(countriesInText('family reunion visa')).toEqual([]);
  });

  it('answers nothing for nothing', () => {
    expect(countriesInText('')).toEqual([]);
    expect(countriesInText(undefined)).toEqual([]);
  });
});
