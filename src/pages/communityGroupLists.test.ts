import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * The lists of groups (Comunidade, /community-groups): a group the person already belongs to
 * says "Abrir", never "Entrar no grupo" — from ONE small read shared by every list (the owner,
 * 2026-10-09: "nada pode pesar na plataforma"). And no figure on them is invented.
 */
const HOOK = readSource('src/hooks/useMyGroupIds.ts');
const COMMUNITY = readSource('src/pages/CommunityPage.tsx');
const GROUPS = readSource('src/pages/CommunityGroupsPage.tsx');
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

  it('both lists switch the label on membership, not on a request per group', () => {
    for (const page of [COMMUNITY, GROUPS]) {
      expect(page).toContain('const myGroupIds = useMyGroupIds();');
      expect(page).toContain("myGroupIds.has(group.id)");
      expect(page).toContain("t('groupOpen')");
    }
  });

  it('joining or leaving refreshes it', () => {
    expect(GROUP_PAGE.match(/invalidateQueries\(\{ queryKey: queryKeys\.community\.myGroups\(currentUserId\) \}\)/g)).toHaveLength(2);
  });
});

describe('nothing on the group lists is invented', () => {
  it('has no random "trending" figure', () => {
    expect(COMMUNITY_DATA).not.toContain('Math.random');
    expect(COMMUNITY).not.toContain('country.trending');
  });

  it('shows each group\'s real member count, and no blanket "high activity"', () => {
    expect(GROUPS).toContain('item.members_count');
    expect(GROUPS).not.toContain("members: '0'");
    expect(GROUPS).not.toContain("t('high')");
  });

  it('names a group by its whole name on the Comunidade page, as the table has it', () => {
    expect(COMMUNITY).toContain('group.flag ? `${group.flag} ${group.name}` : group.name');
    expect(COMMUNITY).not.toContain('getNationalityLabel(group.country_code)');
  });

  it('opens a group with its whole name, as the table has it', () => {
    expect(COMMUNITY).toContain("navigate(`/chat-group/${group.id}`, { state: { name: group.name } })");
    expect(GROUP_PAGE).toContain("const displayName = data.name || nationalityLabel");
  });
});
