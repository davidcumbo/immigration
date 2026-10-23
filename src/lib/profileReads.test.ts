import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';
import { latestMigrationDefinition } from '../test/migrations';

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
    // The account's email is never a column of this page: the only email it draws is a
    // specialist's professional one, from their page.
    expect(PAGE.match(/const PROFILE_PAGE_COLUMNS = \[([^\]]*)\]/)?.[1]).not.toContain("'email'");
    expect(PAGE).not.toContain('profile.email');
  });

  it('someone else\'s row only through the block-aware reads, by a member', () => {
    expect(PAGE).toContain("rpc('get_profile_by_id', { p_user_id: effectiveId })");
    expect(PAGE).toContain('enabled: !!effectiveId && !isOwnProfile && !!sessionUser,');
  });

  it('no attendance read: the badge is the row\'s visa count', () => {
    expect(PAGE).not.toContain("from('event_participants')");
    expect(PAGE).toContain('{(profile.community_visas || 0) > 0 && (');
  });

  it('the sidebar cards wait for a profile to show, a member looking, and what draws them', () => {
    expect(PAGE).toContain("const sidebarCardsShown = !!profile && !!sessionUser && (wide || activeTab === 'about');");
    expect(PAGE).toContain('fetchMemberGroups(effectiveId as string, 5)');
    expect(PAGE).not.toContain("from('group_members')");
    expect(PAGE).not.toContain("from('community_groups')");
  });
});

// One person, one profile (the owner, 2026-10-22): a post is its author's, never a page's, and
// the specialist is the profile's professional extension read by whoever is looking.
describe('the specialist on a profile (ProfilePage)', () => {
  it('the grid filters nothing by page and embeds no page as an author', () => {
    expect(PAGE).not.toContain("'business_id'");
    expect(PAGE).not.toContain('business:business_profiles(');
    expect(PAGE).not.toContain('isBusiness');
    expect(PAGE).not.toContain('businessCache');
  });

  it('your own page is the Hub\'s read; someone else\'s rides on the view, else one read of the listed page', () => {
    expect(PAGE).toContain('const { data: ownPage } = useHubBusinessProfile();');
    expect(PAGE).toContain('if (cached) return cached.businessProfile && specialistFromView(cached.businessProfile);');
    expect(PAGE).toMatch(/\.select\(SPECIALIST_SUMMARY_COLUMNS\)\s*\.eq\('owner_id', effectiveId\)\s*\.eq\('status', 'active'\)\s*\.maybeSingle\(\);/);
    expect(PAGE).toContain('enabled: !!effectiveId && !isOwnProfile && !!sessionUser,');
  });

  it('a visitor with no session gets the public envelope, in one request, or the Join screen', () => {
    expect(PAGE).toContain("queryFn: () => fetchPublicSpecialistProfile(effectiveId || ''),");
    expect(PAGE).toContain('enabled: !!effectiveId && !sessionUser,');
    expect(PAGE).toContain('<Navigate to="/auth" replace state={{ from: location }} />');
    // Every other read waits for a session.
    for (const guard of ["enabled: !!effectiveId && !!sessionUser,", "enabled: coverCountry !== null && !!sessionUser,"]) {
      expect(PAGE).toContain(guard);
    }
  });

  it('the view\'s specialist is read key by key: the summary and the three stats', () => {
    const parser = PAGE.slice(PAGE.indexOf('function specialistFromView('), PAGE.indexOf('/** Short "25 Aug"'));
    for (const key of ['owner_id', 'public_id', 'status', 'category', 'address', 'email', 'phone', 'continent_id', 'country_id']) {
      expect(parser).toContain(`${key}: text('${key}')`);
    }
    expect(parser).toContain("if (!isStringListOrNull(categories)) throw wireShapeError(name, 'categories');");
    expect(parser).toContain("if (!isBooleanOrNull(is_verified)) throw wireShapeError(name, 'is_verified');");
    expect(parser).toContain("if (typeof has_menu !== 'boolean') throw wireShapeError(name, 'has_menu');");
    expect(parser).toContain("if (!isNumberOrNull(rating)) throw wireShapeError(name, 'rating');");
    expect(parser).toContain("if (typeof reviews !== 'number') throw wireShapeError(name, 'reviews');");
  });

  it('the specialist tabs read only when open, and the menu only for a member', () => {
    expect(PAGE).toContain("enabled: shownTab === 'menu' && !!specialist && !!sessionUser,");
    expect(PAGE).toContain("enabled: !!effectiveId && !!sessionUser && shownTab === 'reposts',");
    expect(PAGE).toContain("{shownTab === 'reviews' && specialist && (");
    expect(PAGE).toContain("{shownTab === 'services' && specialist && (");
  });
});

describe('get_cached_profile_view (20261023100000)', () => {
  const latest = latestMigrationDefinition(/create or replace function public\.get_cached_profile_view\(/i, /\n\$\$;/);

  it('counts every post of the author — none is a page\'s any more', () => {
    expect(latest).not.toContain('business_id is null');
  });

  it('hands the owner\'s active page over with the columns the page shares, and the three stats', () => {
    for (const key of ['id', 'owner_id', 'public_id', 'status', 'categories', 'category', 'address', 'email', 'phone', 'continent_id', 'country_id', 'is_verified', 'has_menu', 'rating', 'reviews']) {
      expect(latest, key).toContain(`'${key}',`);
    }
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
