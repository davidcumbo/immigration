import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * "Meus Grupos", by destination country (the owner, 2026-10-09: "por país (país de destino)"),
 * asserted on its source; the grouping itself is tested in lib/groupsByDestination.test.ts.
 */
const PAGE = readSource('src/pages/MyGroups.tsx');

describe('Meus Grupos by destination country', () => {
  it('reads each group\'s destination country with the group: the joined ones embedded in the memberships, the created ones by creator', () => {
    expect(PAGE).toContain("const MY_GROUP_COLUMNS = 'id, name, flag, host_country_code';");
    expect(PAGE.match(/\.select\(MY_GROUP_COLUMNS\)/g)).toHaveLength(1);
    expect(PAGE).toContain('fetchMemberGroups(user.id)');
    expect(readSource('src/lib/memberGroups.ts')).toContain('!inner(id, name, flag, host_country_code)');
    // The seeded member_count column holds made-up figures: never read here.
    expect(PAGE).not.toMatch(/\bmember_count\b/);
  });

  it('shows the groups in one section per country, pinned groups and their country first', () => {
    expect(PAGE).toContain('sectionsByDestination(groups ?? [], pinnedIds)');
    expect(PAGE).toContain('data-testid="my-groups-country"');
    expect(PAGE).toContain("isOther ? t('otherCommunities') : section.label");
    expect(PAGE).toContain('<CountryFlag code={section.key} emoji={section.flag} />');
    expect(PAGE).not.toContain('sortedGroups');
  });

  it('shows each group as one compact row, its pin said in the row rather than in a badge over it', () => {
    expect(PAGE).toContain('data-testid="my-group-card"');
    // One list row per group inside one card per country (the owner, 2026-10-24).
    expect(PAGE).toContain('className="ui-list-row"');
    expect(PAGE).toContain("{isPinned ? t('pinned') : t('clickToChat')}");
    expect(PAGE).not.toContain('absolute top-2 left-2');
    expect(PAGE).not.toContain('block p-6');
  });
});
