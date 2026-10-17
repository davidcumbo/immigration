import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * What a profile visit reads, asserted on its source and on the migration behind the Worker's
 * cached copy. The grid used to bring every post ever published and, inside each one, the full
 * list of its likes, comments and reposts — which the grid never shows.
 */
const PAGE = readSource('src/pages/ProfilePage.tsx');
const VIEW = readSource('supabase/migrations/20261005336000_profile_view_page_and_counters.sql');
const PREVIOUS_VIEW = readSource('supabase/migrations/20261005140000_profile_cartaz_read_paths.sql');

/** The `profile_row` CTE of a get_cached_profile_view definition. */
function profileRow(sql: string): string {
  const fn = sql.slice(sql.indexOf('create or replace function public.get_cached_profile_view'));
  return fn.slice(fn.indexOf('with profile_row as ('), fn.indexOf('profile_posts as ('));
}

describe('the profile grid (ProfilePage)', () => {
  it('never embeds a post\'s likes, comments or reposts: the counts are on the row', () => {
    for (const embed of ['stamps:stamps(', 'comments:comments(', 'reposts:reposts(']) {
      expect(PAGE, embed).not.toContain(embed);
    }
    expect(PAGE).toContain('likes: post.likes_count ?? 0,');
  });

  it('reads a page at a time, older ones from where the list stops', () => {
    expect(PAGE).toContain('const PROFILE_GRID_PAGE_SIZE = 30;');
    expect(PAGE).toContain(".lt('created_at', oldest.timestamp)");
    expect(PAGE).toContain(".lt('created_at', oldest.repostedAt)");
  });

  it('"N Posts" is how many there are, not how many are loaded — counted by the grid\'s own request', () => {
    expect(PAGE).toContain('<span>{postsTotal}</span>');
    expect(PAGE).toContain(".select(PROFILE_POST_SELECT, { count: 'exact' })");
    expect(PAGE).toContain('total: res.count ?? posts.length');
    // No second, HEAD-only request for the count.
    expect(PAGE).not.toContain('head: true');
  });
});

describe('the rest of a profile visit (ProfilePage)', () => {
  it('your own row is the session\'s, cut down to the page\'s columns — never read again', () => {
    expect(PAGE).not.toMatch(/\.from\('profiles'\)/);
    expect(PAGE).toContain('{ ...profilePageRow(ownRow), leadership_country:');
    expect(PAGE).toContain('countryById(leadershipCountryId as string)');
    expect(PAGE).not.toContain("'email'");
  });

  it('someone else\'s row only through the block-aware reads', () => {
    expect(PAGE).toContain("rpc('get_profile_by_id', { p_user_id: effectiveId })");
    expect(PAGE).toContain('enabled: !!effectiveId && !isOwnProfile,');
  });

  it('no attendance read: the badge is the row\'s visa count', () => {
    expect(PAGE).not.toContain("from('event_participants')");
    expect(PAGE).toContain('{(profile.community_visas || 0) > 0 && (');
  });

  it('the sidebar cards wait for a profile to show and for what draws them', () => {
    expect(PAGE).toContain("const sidebarCardsShown = !!profile && (wide || activeTab === 'about');");
    expect(PAGE).toContain('fetchMemberGroups(effectiveId as string, 5)');
    expect(PAGE).not.toContain("from('group_members')");
    expect(PAGE).not.toContain("from('community_groups')");
  });
});

describe('get_cached_profile_view (20261005336000)', () => {
  it('carries no per-post lists', () => {
    for (const list of ["'stamps', coalesce(", "'comments', coalesce(", "'reposts', coalesce("]) {
      expect(VIEW, list).not.toContain(list);
    }
  });

  it('the newest page of posts and of reposts, and the count of all posts', () => {
    expect(VIEW.match(/limit 30/g)).toHaveLength(2);
    expect(VIEW).toContain("'postsCount', (select value from posts_count),");
  });

  it('keeps the profile row — with the cartaz — exactly as the previous definition had it', () => {
    const row = profileRow(VIEW);
    expect(row).toContain("'poster_url', p.poster_url, 'poster_background_id', p.poster_background_id");
    expect(row).toBe(profileRow(PREVIOUS_VIEW));
  });

  it('stays signed-in only', () => {
    expect(VIEW).toContain('revoke all on function public.get_cached_profile_view(uuid) from public, anon;');
    expect(VIEW).toContain('grant execute on function public.get_cached_profile_view(uuid) to authenticated;');
  });
});
