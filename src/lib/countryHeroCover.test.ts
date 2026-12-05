import { describe, expect, it } from 'vitest';
import { COUNTRY_CAPITAL_COVERS, countryCapitalCoverSrc } from './countryHeroCover';

describe('countryCapitalCoverSrc', () => {
  it('returns a stable capital cover for the same country', () => {
    expect(COUNTRY_CAPITAL_COVERS.length).toBeGreaterThan(4);
    const a = countryCapitalCoverSrc('AO', 'Luanda');
    const b = countryCapitalCoverSrc('AO', 'Luanda');
    expect(a).toBe(b);
    expect(a.startsWith('/covers/')).toBe(true);
  });

  it('spreads different capitals across the cover set', () => {
    const covers = new Set(
      [
        ['AO', 'Luanda'],
        ['PT', 'Lisbon'],
        ['BR', 'Brasília'],
        ['FR', 'Paris'],
        ['KE', 'Nairobi'],
        ['US', 'Washington'],
        ['JP', 'Tokyo'],
        ['EG', 'Cairo'],
      ].map(([code, capital]) => countryCapitalCoverSrc(code, capital)),
    );
    expect(covers.size).toBeGreaterThan(1);
  });
});
