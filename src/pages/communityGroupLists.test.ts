import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * The groups on the Comunidade page, each inside its community (the owner, 2026-10-09: "devem
 * estar organizados sempre em comunidades"): a group the person already belongs to says "Abrir",
 * never "Entrar no grupo" — from ONE small read shared by the whole app ("nada pode pesar na
 * plataforma"). And no figure on them is invented.
 */
const HOOK = readSource('src/hooks/useMyGroupIds.ts');
const COMMUNITY = readSource('src/pages/CommunityPage.tsx');
const COMMUNITY_DATA = readSource('src/hooks/queries/useCommunity.ts');
const GROUP_PAGE = readSource('src/pages/ChatGroupPage.tsx');

describe('"Abrir" for the groups a person belongs to', () => {
  it('reads one column of the person\'s own memberships, once, through the shared cache', () => {
    expect(HOOK).toContain("queryKey: queryKeys.community.myGroups(viewerId)");
    expect(HOOK).toContain(".select('group_id')");
    expect(HOOK).toContain(".eq('user_id', viewerId!)");
    expect(HOOK).toContain('.limit(MY_GROUPS_CAP)');
    expect(HOOK).toContain('enabled: Boolean(viewerId)');
  });

  it('switches the label on membership, not on a request per group', () => {
    expect(COMMUNITY).toContain('const myGroupIds = useMyGroupIds();');
    expect(COMMUNITY).toContain('myGroupIds.has(group.id)');
    expect(COMMUNITY).toContain("t('groupOpen')");
  });

  it('joining or leaving refreshes it', () => {
    expect(GROUP_PAGE.match(/invalidateQueries\(\{ queryKey: queryKeys\.community\.myGroups\(currentUserId\) \}\)/g)).toHaveLength(2);
  });
});

describe('the groups are shown inside their communities', () => {
  it('builds the communities from the groups, each group under one of them', () => {
    expect(COMMUNITY_DATA).toContain('grouped[key].subGroups.push({');
    expect(COMMUNITY).toContain('country.subGroups.map(renderGroup)');
  });

  it('shows each group as a compact card: its name, then its members beside a small pill', () => {
    expect(COMMUNITY).toContain('data-testid="community-group-card"');
    // A row of the country's list, its action the platform's pill (the owner, 2026-10-24).
    // On a phone the pill is icon-only (no keep-label) so "Entrar no Grupo" cannot wrap tall.
    expect(COMMUNITY).toContain("className={myGroupIds.has(group.id) ? 'ui-pill' : 'ui-pill ui-pill--primary'}");
    expect(COMMUNITY).not.toContain('ui-pill--keep-label');
    // No more full-width button under every group.
    expect(COMMUNITY).not.toContain('w-full py-2.5 bg-cta');
  });
});

describe('nothing on the Comunidade page is invented', () => {
  it('has no random "trending" figure', () => {
    expect(COMMUNITY_DATA).not.toContain('Math.random');
    expect(COMMUNITY).not.toContain('country.trending');
  });

  it('counts the members the database keeps — never the seeded member_count column', () => {
    expect(COMMUNITY_DATA).toContain('member_count: group.members_count || 0');
    // A community's members are its groups' members, summed as a number.
    expect(COMMUNITY_DATA).toContain('grouped[key].members += group.members_count || 0;');
  });

  it('says "1 membro" and "1 Grupo", never "1 membros"', () => {
    expect(COMMUNITY).toContain("count === 1 ? t('groupMembersOne')");
    expect(COMMUNITY).toContain("count === 1 ? t('communityGroupsOne')");
    expect(COMMUNITY).not.toContain("t('members')");
    expect(COMMUNITY).not.toContain("{country.groups} {t('groups')}");
  });

  it('names a group by its whole name, as the table has it', () => {
    expect(COMMUNITY).toContain('group.flag ? `${group.flag} ${group.name}` : group.name');
    expect(COMMUNITY).not.toContain('getNationalityLabel(group.country_code)');
  });

  it('opens a group with its whole name, as the table has it', () => {
    expect(COMMUNITY).toContain("navigate(`/chat-group/${group.id}`, { state: { name: group.name } })");
    expect(GROUP_PAGE).toContain("const displayName = data.name || nationalityLabel");
  });
});

describe('each country of the Comunidade opens its own page; its leader lives there', () => {
  it('a country row is a link to /countries/<code> on its Comunidade tab; "Outras comunidades" still opens in place', () => {
    expect(COMMUNITY).toContain('const hasPage = /^[A-Z]{2}$/.test(country.id);');
    expect(COMMUNITY).toContain('<Link to={`/countries/${country.id.toLowerCase()}?tab=comunidade`} className="ui-list-row" data-testid="community-country-row" data-guide="community-country">');
    expect(COMMUNITY).toContain('aria-expanded={open}');
  });

  it('a country\'s avatar is its flag in a circle, with no frame', () => {
    expect(COMMUNITY).toContain('<CountryFlag code={country.id} emoji={country.flag} size="avatar" />');
    expect(readSource('src/components/ui/CountryFlag.tsx')).toContain("className: 'h-10 w-10 rounded-full'");
  });

  it('a search still shows the groups it matches, under their country', () => {
    expect(COMMUNITY).toContain('countryHasSubgroupMatch(country) ? country.subGroups.filter(groupMatches) : []');
  });

  it('the national leader is no longer on the Comunidade page — only on the country page\'s Comunidade tab', () => {
    expect(COMMUNITY).not.toContain('officialNationalLeaderBadge');
    expect(COMMUNITY).not.toContain('country.leader');
    const tab = readSource('src/components/countries/CountryCommunity.tsx');
    expect(tab).toContain("t('officialNationalLeaderBadge')");
    expect(tab).toContain('community.eventsOrganized');
  });
});
