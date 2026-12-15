import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * The Home sidebar (jobs/accommodations/businesses/blog preview) used to be 4 direct,
 * uncached Supabase reads fired on every Home load, for data that is identical for every
 * authenticated caller (see worker/cache/homeSidebar.ts for the RLS proof). It is now one
 * fetch to the Redis-backed Worker route `/api/home/sidebar`.
 *
 * This file asserts, against the Feed.tsx source, the properties that matter for Home's
 * loading behaviour and for the "never break Home" requirement:
 *   - the sidebar fetch carries the caller's own session token (not a service credential)
 *   - a failed/slow sidebar fetch cannot throw into the effect and cannot block the main feed
 *   - the main feed's isLoading (which gates the primary skeleton) is never derived from the
 *     sidebar's own loading state — the two must stay independent
 *
 * No rendering harness exists in this suite (see publicFeedGuard.test.ts) — asserted against
 * source directly, the same approach used for the rest of Feed.tsx's loading guarantees.
 */

const FEED_SOURCE = readSource('src/components/Feed.tsx');

/**
 * The sidebar's `useQuery({ ... })` options object.
 *
 * The sidebar was a useEffect + 6 useState until Phase 4; it is now a normal
 * query (so repeat Home navigation is a cache hit rather than a fresh
 * request). Every guarantee this file asserted about the old effect still
 * has to hold — the mechanism changed, the requirements did not — so this
 * extracts the query block the same way the old helper extracted the effect.
 */
function sidebarQueryBlock(): string {
  const anchor = FEED_SOURCE.indexOf('queryKey: queryKeys.home.sidebar()');
  expect(anchor, 'sidebar query not found').toBeGreaterThan(-1);

  const start = FEED_SOURCE.lastIndexOf('useQuery({', anchor);
  expect(start, 'useQuery({ opening for the sidebar query not found').toBeGreaterThan(-1);

  // Balance braces from the options object's opening brace so the block ends
  // at this call's own close, not at the first nested object's.
  let depth = 0;
  let index = FEED_SOURCE.indexOf('{', start);
  const blockStart = index;
  for (; index < FEED_SOURCE.length; index++) {
    if (FEED_SOURCE[index] === '{') depth++;
    else if (FEED_SOURCE[index] === '}') {
      depth--;
      if (depth === 0) break;
    }
  }
  return FEED_SOURCE.slice(blockStart, index + 1);
}

describe('Home sidebar is fetched from the cached Worker route, not 4 direct Supabase reads', () => {
  it('calls the /api/home/sidebar route', () => {
    // Through platformUrl (src/lib/platform.ts): the same relative route on the web, the site's on the phone.
    expect(sidebarQueryBlock()).toContain("fetch(platformUrl('/api/home/sidebar')");
  });

  it('sends the caller\'s own session token, never a service credential', () => {
    const block = sidebarQueryBlock();
    // The token supabase-js holds now (lib/freshAccessToken.ts), never React state's copy.
    expect(block).toContain('const token = await freshAccessToken();');
    expect(block).toMatch(/Authorization:\s*`Bearer \$\{token\}`/);
    expect(block).not.toContain('access_token');
    expect(block).not.toContain('service_role');
    expect(block).not.toContain('SERVICE_ROLE');
  });

  it('no longer queries blog_posts/jobs/accommodations/business_profiles directly for the sidebar', () => {
    const block = sidebarQueryBlock();
    expect(block).not.toMatch(/supabase\s*\.from\(['"](blog_posts|jobs|accommodations|business_profiles)['"]\)/);
  });

  it('a failed or network-error sidebar fetch degrades to null rather than throwing (fail-open)', () => {
    const block = sidebarQueryBlock();
    // Preserved from the effect version: a Worker/network hiccup must degrade
    // to the fallback content, not surface as an error state that blanks the
    // sidebar. `.catch(() => null)` on the fetch, then a null return for any
    // non-ok response.
    expect(block).toMatch(/\.catch\(\(\)\s*=>\s*null\)/);
    expect(block).toMatch(/if \(!response\?\.ok\) return null;/);
  });

  it('is skipped entirely for an anonymous visitor', () => {
    // Replaces the old effect's `if (isAnonymous) return;` early exit. Same
    // guarantee — an anonymous Home render fires zero sidebar requests — via
    // the query's own enabled gate.
    expect(sidebarQueryBlock()).toMatch(/enabled:\s*!isAnonymous\s*&&\s*!!session/);
  });

  it('is cached rather than refetched on every Home mount', () => {
    // The actual point of the migration: without a domain policy it would
    // inherit the 60s global default; publicContentQueryOptions gives the
    // shared, non-personalised payload a sensible reuse window.
    expect(sidebarQueryBlock()).toContain('...publicContentQueryOptions()');
  });

  it('threads the AbortSignal so navigating away cancels it', () => {
    const block = sidebarQueryBlock();
    expect(block).toMatch(/queryFn: async \(\{ signal \}\)/);
    expect(block).toMatch(/\bsignal,/);
  });
});

describe('the sidebar never gates the primary feed skeleton', () => {
  it('the feed skeleton is derived from the feed alone, never from loadingSidebar', () => {
    const skeletonLine = FEED_SOURCE.match(/const showFeedSkeleton = [^;]+;/)?.[0] ?? '';
    expect(skeletonLine).toBe("const showFeedSkeleton = feed.status === 'loading';");
    expect(skeletonLine).not.toContain('loadingSidebar');
  });

  it('the sidebar query and the main feed query are declared as separate hooks', () => {
    const sidebarStart = FEED_SOURCE.indexOf('queryKey: queryKeys.home.sidebar()');
    const mainFeed = FEED_SOURCE.indexOf("useHomeFeed({ session, t, enabled: feedMode === 'text' })");
    expect(sidebarStart).toBeGreaterThan(-1);
    expect(mainFeed).toBeGreaterThan(-1);
    // Two independent hooks: neither awaits or gates the other, so a slow sidebar cannot
    // delay the feed and vice versa. The feed's hook never mentions the sidebar at all.
    expect(readSource('src/hooks/useHomeFeed.ts')).not.toMatch(/sidebar/i);
  });

  it('is fetched for every signed-in session (desktop rail + phone specialists strip)', () => {
    expect(FEED_SOURCE).toContain('const SIDEBAR_MIN_WIDTH = 1024;');
    expect(sidebarQueryBlock()).toMatch(/enabled:\s*!isAnonymous\s*&&\s*!!session/);
    expect(sidebarQueryBlock()).not.toMatch(/enabled:\s*!isAnonymous\s*&&\s*!!session\s*&&\s*isWide/);
    expect(FEED_SOURCE).toContain('withHomeSpecialistsRail');
    expect(FEED_SOURCE).toContain("item.type === 'specialists_suggestions'");
  });
});

describe('the specialists rail opens the person behind the page', () => {
  it('links each row to /profile/<owner_id>, never to a page address, and draws no row without an owner', () => {
    // A specialist's page is their profile (one profile per person, 2026-10-23): the Worker
    // selects `owner_id` (worker/cache/homeSidebar.ts) and the rail opens it. An entry the edge
    // cached before that column existed has no profile to open and is left out by a type
    // guard that checks every field the row's type promises — not by a cast.
    expect(FEED_SOURCE).toContain('navigate(`/profile/${spec.owner_id}`)');
    expect(FEED_SOURCE).toContain('.filter(isSidebarSpecialistRow)');
    expect(FEED_SOURCE).toContain("&& typeof row.owner_id === 'string'");
    for (const guard of ['isWireStringOrNull(row.business_name)', 'isWireStringListOrNull(row.categories)', 'isWireBooleanOrNull(row.is_verified)']) {
      expect(FEED_SOURCE).toContain(guard);
    }
    expect(FEED_SOURCE).not.toContain('/specialists/');
  });
});
