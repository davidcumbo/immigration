import { describe, expect, it } from 'vitest';
import { OTHER_DESTINATION_KEY } from './communityGeo';
import { sectionsByDestination } from './groupsByDestination';

const g = (id: string, name: string, host?: string | null) =>
  host === undefined ? { id, name } : { id, name, host_country_code: host };

const MINE = [
  g('a', 'Angolanos em Portugal', 'PT'),
  g('b', 'Brasileiros em Portugal', 'PT'),
  g('c', 'Angolanos em Alemanha', 'DE'),
  g('d', 'Estudantes Angolanos no Exterior', null),
  g('e', 'Angolanos em EUA', 'US'),
  g('f', 'Comunidade Global CPLP', null),
];
const shape = (sections: ReturnType<typeof sectionsByDestination<{ id: string; name: string }>>) =>
  sections.map((s) => [s.key, s.groups.map((group) => group.id).join('')]);

describe('Meus Grupos by destination country', () => {
  it('puts each group under the country it is in, and the rest under the other communities, last', () => {
    expect(shape(sectionsByDestination(MINE, []))).toEqual([
      ['DE', 'c'], ['US', 'e'], ['PT', 'ab'], [OTHER_DESTINATION_KEY, 'fd'],
    ]);
  });

  it('names and flags each country as the Comunidade page does', () => {
    const [germany, usa, portugal, other] = sectionsByDestination(MINE, []);
    expect([germany.label, germany.flag]).toEqual(['Alemanha', '🇩🇪']);
    expect([usa.label, portugal.label]).toEqual(['Estados Unidos', 'Portugal']);
    expect([other.label, other.flag]).toEqual(['', '🌍']);
  });

  it('keeps a pinned group at the top: first in its country, its country first, in pin order', () => {
    expect(shape(sectionsByDestination(MINE, ['b', 'f']))).toEqual([
      ['PT', 'ba'], [OTHER_DESTINATION_KEY, 'fd'], ['DE', 'c'], ['US', 'e'],
    ]);
  });

  it('reads the country from the name only for a row from before the database link', () => {
    const [legacy] = sectionsByDestination([g('x', 'Cabo-verdianos em Portugal')], []);
    expect(legacy.key).toBe('PT');
    // A row that carries the link is never second-guessed by its name.
    const [linked] = sectionsByDestination([g('y', 'Cabo-verdianos em Portugal', null)], []);
    expect(linked.key).toBe(OTHER_DESTINATION_KEY);
  });

  it('has no section for nothing', () => {
    expect(sectionsByDestination([], ['a'])).toEqual([]);
  });
});
