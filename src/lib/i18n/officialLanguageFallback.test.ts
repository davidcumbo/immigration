import { describe, expect, it } from 'vitest';
import {
  deliveryLanguage,
  mappedDeliveryLanguage,
  officialGeoLanguage,
  prefersFrenchOfficial,
} from './officialLanguageFallback';

describe('officialLanguageFallback', () => {
  it('maps African UI locales to a country official language for geo tables', () => {
    expect(officialGeoLanguage('ln')).toBe('fr');
    expect(officialGeoLanguage('kg')).toBe('fr');
    expect(officialGeoLanguage('umb')).toBe('pt');
    expect(officialGeoLanguage('ibinda')).toBe('pt');
    expect(officialGeoLanguage('zu')).toBe('en');
    expect(officialGeoLanguage('om')).toBe('en');
    expect(officialGeoLanguage('am')).toBe('en');
  });

  it('keeps core UI languages on themselves', () => {
    expect(officialGeoLanguage('pt')).toBe('pt');
    expect(officialGeoLanguage('fr')).toBe('fr');
    expect(officialGeoLanguage('en')).toBe('en');
    expect(officialGeoLanguage('sw')).toBe('sw');
  });

  it('flags Francophone African locales for French official wording', () => {
    expect(prefersFrenchOfficial('ln')).toBe(true);
    expect(prefersFrenchOfficial('umb')).toBe(false);
  });

  it('uses the same map for notification / e-mail delivery', () => {
    expect(deliveryLanguage('ln-CD')).toBe('fr');
    expect(deliveryLanguage('umb')).toBe('pt');
    expect(deliveryLanguage('zu-ZA')).toBe('en');
  });

  it('mappedDeliveryLanguage returns null for unknown device tags (not a silent pt)', () => {
    expect(mappedDeliveryLanguage('ln')).toBe('fr');
    expect(mappedDeliveryLanguage('umb-AO')).toBe('pt');
    expect(mappedDeliveryLanguage('de')).toBeNull();
    expect(mappedDeliveryLanguage(null)).toBeNull();
  });
});

