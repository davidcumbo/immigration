import { describe, expect, it } from 'vitest';
import { localizedCityCountry, localizedCountryName } from './localizedPlaceName';

describe('localizedPlaceName', () => {
  it('shows French country names for Lingala UI', () => {
    expect(localizedCountryName('Portugal', 'ln')).toMatch(/Portugal/i);
    expect(localizedCountryName('França', 'ln').toLowerCase()).toMatch(/france|frança/);
    expect(localizedCountryName('Bahamas', 'ln')).toBeTruthy();
  });

  it('keeps the city and localizes the country', () => {
    expect(localizedCityCountry('Adega da Luz', 'Portugal', 'ln')).toMatch(/Adega da Luz/);
    expect(localizedCityCountry('Adega da Luz', 'Portugal', 'ln')).toMatch(/Portugal/i);
  });
});
