import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';
import { COMMUNITIES_PATH, communityGroupPath, communityGroupsTarget } from './communityRoutes';

const GROUP = '0196c8b0-dc06-4caa-a87e-d8d123113a5e';

describe('the old loose list of groups leads into the communities', () => {
  it('opens the communities', () => {
    expect(communityGroupsTarget('')).toBe('/community');
    expect(communityGroupsTarget('?q=angola')).toBe('/community');
  });

  it('opens the group a link names', () => {
    expect(communityGroupsTarget(`?id=${GROUP}`)).toBe(`/chat-group/${GROUP}`);
    expect(communityGroupPath(GROUP)).toBe(`/chat-group/${GROUP}`);
  });

  it('ignores an id that is not a group id', () => {
    for (const id of ['../admin', '%2F%2Fevil.example', 'abc', `${GROUP}/x`, `${GROUP}?a=1`]) {
      expect(communityGroupsTarget(`?id=${id}`), id).toBe(COMMUNITIES_PATH);
    }
  });
});

describe('no page lists groups outside their community', () => {
  const APP = readSource('src/App.tsx');

  it('routes both old addresses to the communities, and has no loose-list page', () => {
    expect(APP).toContain('<Route path="/community-groups" element={<CommunityGroupsRedirect />} />');
    expect(APP).toContain('<Route path="/groups" element={<CommunityGroupsRedirect />} />');
    expect(APP).not.toContain('CommunityGroupsPage');
  });

  it('sends every link that meant "the groups" to the communities', () => {
    for (const file of ['src/lib/paths/shortHub.ts', 'src/lib/paths/deepLinks.ts', 'src/lib/panfiloPlatform.ts', 'src/components/BusinessPage.tsx']) {
      expect(readSource(file), file).not.toMatch(/['"`]\/(community-)?groups['"`?]/);
    }
  });
});
