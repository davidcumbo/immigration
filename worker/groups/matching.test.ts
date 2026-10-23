import { describe, expect, it } from 'vitest';
import { groupHost, rankGroups, toMatchableGroup, type MatchableGroup } from './matching';

const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;

const ANGOLANOS_PT: MatchableGroup = { id: id(1), name: 'Angolanos em Portugal', origin_country_code: 'AO', host_country_code: 'PT', members: 1200 };
const BRASILEIROS_PT: MatchableGroup = { id: id(2), name: 'Brasileiros em Portugal', origin_country_code: 'BR', host_country_code: 'PT', members: 9000 };
const ANGOLANOS_FR: MatchableGroup = { id: id(3), name: 'Angolanos na França', origin_country_code: 'AO', host_country_code: 'FR', members: 300 };
const ANGOLANOS_EXTERIOR: MatchableGroup = { id: id(4), name: 'Angolanos no Exterior', origin_country_code: 'AO', host_country_code: null, members: 4000 };
const CABOVERDIANOS_FR: MatchableGroup = { id: id(5), name: 'Cabo-verdianos na França', origin_country_code: 'CV', host_country_code: 'FR', members: 50 };
const ALL = [BRASILEIROS_PT, ANGOLANOS_EXTERIOR, ANGOLANOS_FR, ANGOLANOS_PT, CABOVERDIANOS_FR];

describe('rankGroups — the exact group first, then the destination, then the nationality', () => {
  it('an Angolan going to Portugal gets "Angolanos em Portugal" first, with the reasons as codes', () => {
    const ranked = rankGroups(ALL, { originCode: 'AO', destinationCode: 'PT' });
    expect(ranked.map((m) => m.group.name)).toEqual(['Angolanos em Portugal', 'Brasileiros em Portugal', 'Angolanos no Exterior', 'Angolanos na França']);
    expect(ranked[0]).toMatchObject({ exact: true, origin: 'AO', host: 'PT', reasons: ['exact_match'] });
    expect(ranked[1]).toMatchObject({ exact: false, reasons: ['destination_match'] });
    expect(ranked[2]).toMatchObject({ exact: false, host: null, reasons: ['origin_match', 'worldwide'] });
    expect(ranked[3]).toMatchObject({ exact: false, reasons: ['origin_match'] });
  });

  it('leaves out a group with nothing in common, and answers nothing when the profile says nothing', () => {
    expect(rankGroups(ALL, { originCode: 'AO', destinationCode: 'PT' }).some((m) => m.group.id === CABOVERDIANOS_FR.id)).toBe(false);
    expect(rankGroups(ALL, { originCode: null, destinationCode: null })).toEqual([]);
  });

  it('with only a destination, the destination\'s groups come biggest first', () => {
    const ranked = rankGroups(ALL, { originCode: null, destinationCode: 'PT' });
    expect(ranked.map((m) => m.group.name)).toEqual(['Brasileiros em Portugal', 'Angolanos em Portugal']);
    expect(ranked.every((m) => !m.exact && m.reasons.includes('destination_match'))).toBe(true);
  });

  it('a search by name keeps the groups named so (prefix of a word) and the member\'s exact group, nothing else', () => {
    const ranked = rankGroups(ALL, { originCode: 'CV', destinationCode: 'PT', queryWords: ['angolano'] });
    // The one named so AND in the member's destination first; then the named ones, biggest first.
    expect(ranked.map((m) => m.group.name)).toEqual(['Angolanos em Portugal', 'Angolanos no Exterior', 'Angolanos na França']);
    expect(ranked[0].reasons).toEqual(['destination_match', 'name_match']);
    expect(ranked[1].reasons).toEqual(['name_match']);
    // A one-letter word never matches anything.
    expect(rankGroups(ALL, { originCode: null, destinationCode: null, queryWords: ['a'] })).toEqual([]);
  });

  it('respects the limit', () => {
    expect(rankGroups(ALL, { originCode: 'AO', destinationCode: 'PT' }, 2)).toHaveLength(2);
  });
});

describe('the cached row → a matchable group', () => {
  it('reads the links when the row carries them, and the legacy country_code when it does not', () => {
    expect(toMatchableGroup({ id: id(1), name: ' Angolanos em Portugal ', origin_country_code: 'AO', host_country_code: 'PT', members_count: 12, member_count: 3 }))
      .toEqual({ id: id(1), name: 'Angolanos em Portugal', origin_country_code: 'AO', host_country_code: 'PT', members: 12 });
    // Linked to "no single country": the link decides, the name is not read.
    const worldwide = toMatchableGroup({ id: id(4), name: 'Angolanos no Exterior', country_code: 'ao', host_country_code: null, members_count: null })!;
    expect(worldwide).toMatchObject({ origin_country_code: 'AO', host_country_code: null, members: null });
    expect(groupHost(worldwide)).toBeNull();
    // A row from before the link: the name decides, as the platform always did.
    const legacy = toMatchableGroup({ id: id(2), name: 'Brasileiros em Portugal', country_code: 'br', member_count: '7' })!;
    expect(legacy).toMatchObject({ origin_country_code: 'BR', host_country_code: undefined, members: 7 });
    expect(groupHost(legacy)).toBe('PT');
  });

  it('refuses what is not a group', () => {
    expect(toMatchableGroup({ id: 'nope', name: 'x' })).toBeNull();
    expect(toMatchableGroup({ id: id(9), name: '' })).toBeNull();
    expect(toMatchableGroup({ id: id(9), name: 'Grupo', country_code: 'Angola' })).toMatchObject({ origin_country_code: null });
  });
});
