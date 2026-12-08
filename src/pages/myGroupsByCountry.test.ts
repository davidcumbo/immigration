import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * "Meus Grupos" is a flat list of the member's groups (no country section headers).
 * Destination grouping helpers remain for Comunidade; this page no longer uses them.
 */
const PAGE = readSource('src/pages/MyGroups.tsx');

describe('Meus Grupos flat list', () => {
  it('reads each group with the fields the rows show', () => {
    expect(PAGE).toContain("const MY_GROUP_COLUMNS = 'id, name, flag, host_country_code, country_code, category, system_key';");
    expect(PAGE.match(/\.select\(MY_GROUP_COLUMNS\)/g)).toHaveLength(1);
    expect(PAGE).toContain('fetchMemberGroups(user.id)');
    // The seeded member_count column holds made-up figures: never read here.
    expect(PAGE).not.toMatch(/\bmember_count\b/);
  });

  it('shows one flat list — no country headings or national leader cards', () => {
    expect(PAGE).toContain('data-testid="my-groups-list"');
    expect(PAGE).toContain('visibleGroups');
    expect(PAGE).not.toContain('sectionsByDestination');
    expect(PAGE).not.toContain('data-testid="my-groups-country"');
    expect(PAGE).not.toContain('CountryFlag');
    expect(PAGE).not.toContain('NationalLeaderCard');
    expect(PAGE).not.toContain('useNationalLeaders');
  });

  it('shows each group as one compact row, its pin said in the row rather than in a badge over it', () => {
    expect(PAGE).toContain('data-testid="my-group-card"');
    expect(PAGE).toContain('className="ui-list-row"');
    expect(PAGE).toContain("{isPinned ? t('pinned') : t('clickToChat')}");
    expect(PAGE).not.toContain('absolute top-2 left-2');
    expect(PAGE).not.toContain('block p-6');
  });

  it('puts search in the page header lupa (expands like group chat), not a filter bar under the title', () => {
    expect(PAGE).toContain('search={{');
    expect(PAGE).toContain('showSearch');
    expect(PAGE).not.toContain('<PageFilterBar');
  });
});
