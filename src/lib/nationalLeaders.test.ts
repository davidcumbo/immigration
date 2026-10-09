import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';

/** A PostgREST stand-in: records each read and answers it from the rows given. */
const reads: Array<{ table: string; select: string; filters: Array<[string, string, unknown]> }> = [];
let rows: Record<string, unknown[]> = {};
vi.mock('./supabase', () => ({
  supabase: {
    from(table: string) {
      const read = { table, select: '', filters: [] as Array<[string, string, unknown]> };
      reads.push(read);
      const chain = {
        select(columns: string) { read.select = columns; return chain; },
        in(column: string, values: unknown[]) { read.filters.push(['in', column, values]); return chain; },
        eq(column: string, value: unknown) { read.filters.push(['eq', column, value]); return chain; },
        then(resolve: (result: { data: unknown[]; error: null }) => unknown) {
          return Promise.resolve({ data: rows[table] ?? [], error: null }).then(resolve);
        },
      };
      return chain;
    },
  },
}));

const { countryIdsByDestination, nationalLeadersByDestination } = await import('./nationalLeaders');

beforeEach(() => { reads.length = 0; rows = {}; });

describe('the HIMMIH national leader of a destination country', () => {
  it('finds each country by the name the countries table uses — the other communities have none', async () => {
    rows = { countries: [{ id: 'c-pt', name: 'Portugal' }, { id: 'c-mz', name: 'Moçambique' }] };
    expect(await countryIdsByDestination(['PT', 'OTHER', 'MZ'])).toEqual({ PT: 'c-pt', MZ: 'c-mz' });
    // MZ is not in the destination list: its Portuguese name still finds its row.
    expect(reads).toEqual([{ table: 'countries', select: 'id, name', filters: [['in', 'name', ['Portugal', 'Moçambique']]] }]);
  });

  it('is the profile with the leader role for that country — never a coordinator', async () => {
    rows = {
      countries: [{ id: 'c-pt', name: 'Portugal' }],
      profiles: [{ id: 'u-1', full_name: 'Janeth Bekombe', avatar_url: null, leadership_country_id: 'c-pt' }],
    };
    expect(await nationalLeadersByDestination(['PT'])).toEqual({ PT: { id: 'u-1', full_name: 'Janeth Bekombe', avatar_url: null } });
    expect(reads[1]).toEqual({
      table: 'profiles',
      select: 'id, full_name, avatar_url, leadership_country_id',
      filters: [['in', 'leadership_country_id', ['c-pt']], ['eq', 'platform_role', 'leader']],
    });
  });

  it('reads nothing when there is no country to ask about', async () => {
    expect(await nationalLeadersByDestination(['OTHER'])).toEqual({});
    expect(reads).toEqual([]);
  });
});

describe('both pages show the same leader', () => {
  it('the Comunidade page and "Meus Grupos" read it through this one lookup', () => {
    const community = readSource('src/hooks/queries/useCommunity.ts');
    expect(community).toContain('await countryIdsByDestination(Object.keys(grouped))');
    expect(community).toContain('nationalLeadersByCountryId(countryIds)');
    expect(community).not.toContain(".eq('platform_role', 'leader')");
    const myGroups = readSource('src/pages/MyGroups.tsx');
    expect(myGroups).toContain('useNationalLeaders(allSections.map((section) => section.key))');
    expect(myGroups).toContain('<NationalLeaderCard leader={leaders[section.key]} countryName={section.label} />');
  });
});
