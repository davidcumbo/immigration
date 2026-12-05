import { describe, expect, it } from 'vitest';
import { visitCountryCodesFromKey } from './ProfileVisitProofStack';

describe('visitCountryCodesFromKey', () => {
  it('parses sorted unique ISO2 codes from the summary key', () => {
    expect(visitCountryCodesFromKey('PT,US')).toEqual(['PT', 'US']);
    expect(visitCountryCodesFromKey('pt, PT ,us')).toEqual(['PT', 'US']);
  });

  it('drops empty and non-ISO parts', () => {
    expect(visitCountryCodesFromKey('')).toEqual([]);
    expect(visitCountryCodesFromKey('PT,XXL,1,')).toEqual(['PT']);
  });
});
