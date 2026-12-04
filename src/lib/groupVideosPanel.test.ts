import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Conteúdo reads posts by the group's members, and only once that tab is open.
 * It used to read every post ever shared to the group on every open of the group.
 * Cover stories are a separate Worker path — never a new direct rpc from this page.
 */
const PAGE = readSource('src/pages/ChatGroupPage.tsx');
const OPEN = PAGE.slice(PAGE.indexOf('Everything that belongs to the GROUP'), PAGE.indexOf('const handleGlobalClick'));

describe('the group content tab', () => {
  it('does not read member posts while the group itself is opening', () => {
    expect(OPEN).not.toContain('loadGroupContent');
    expect(OPEN).not.toContain('fetchGroupVideos');
    expect(OPEN).not.toContain("from('post_community_groups')");
  });

  it('asks for one page, and only after Conteúdo is opened', () => {
    expect(PAGE).toContain("rpc('group_content_page'");
    expect(PAGE).toContain("activeTab !== 'content'");
    expect(PAGE).toContain('p_limit: GROUP_CONTENT_PAGE');
    expect(PAGE).toContain('groupContentHasMore');
    expect(PAGE).toContain('<GroupContentComment');
    expect(PAGE).not.toContain(".from('post_community_groups')");
    expect(PAGE).not.toContain("count: 'exact'");
    expect(PAGE).not.toContain('groupVideosTotal');
  });

  it('does not add a direct group_stories_page call (Worker only)', () => {
    expect(PAGE).not.toContain("rpc('group_stories_page'");
    expect(PAGE).toContain('fetchGroupStories');
  });
});
