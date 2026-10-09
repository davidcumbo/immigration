import { describe, expect, it } from 'vitest';
import { getDestinationLabel, matchDestinationCountry } from './communityGeo';

/**
 * Where a community group is. Since 20261009245000 the database link (host_country_code) decides;
 * the old suffix match on the name is only for a row from before the link.
 */
describe('matchDestinationCountry', () => {
  it('takes the database link when the row carries it', () => {
    expect(matchDestinationCountry('Angolanos em Portugal', 'PT')).toEqual({ key: 'PT', label: 'Portugal', flag: '🇵🇹' });
  });

  it('lets the link win over the name — a host set by hand is the truth', () => {
    expect(matchDestinationCountry('Brasileiros na Grande Lisboa', 'PT')?.key).toBe('PT');
    expect(matchDestinationCountry('Angolanos em Portugal', 'ES')?.key).toBe('ES');
  });

  it('reads NULL as "no single country", never falling back to the name', () => {
    expect(matchDestinationCountry('Estudantes Angolanos no Exterior', null)).toBeNull();
    expect(matchDestinationCountry('Cabo-verdianos em Itália', null)).toBeNull();
  });

  it('still reads the name for a row from before the link', () => {
    expect(matchDestinationCountry('Angolanos em Portugal')?.key).toBe('PT');
    expect(matchDestinationCountry('Indians in USA')?.key).toBe('US');
    expect(matchDestinationCountry('Comunidade Global CPLP')).toBeNull();
  });

  it('names and flags a country the old list never needed, from the ISO code alone', () => {
    const iceland = matchDestinationCountry('Brasileiros na Islândia', 'IS');
    expect(iceland?.key).toBe('IS');
    expect(iceland?.flag).toBe('🇮🇸');
    expect(iceland?.label).toMatch(/isl/i);
    expect(getDestinationLabel('IS')).toMatch(/isl/i);
  });

  it('refuses something that is not a code', () => {
    expect(matchDestinationCountry('x', 'Portugal')).toBeNull();
  });
});
