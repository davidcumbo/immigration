import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * `/` stays in the public route allowlist (see publicRouteNarrowing.test.ts) because it is
 * genuinely the platform's SEO landing page — but the component it renders is `<Feed />`, the
 * main social product. This file is the guarantee that those two facts don't contradict each
 * other: it checks, against the actual source, that an anonymous render of Feed fires zero
 * data-fetching queries and instead returns a static landing view.
 *
 * No component-rendering harness (React Testing Library or similar) exists anywhere in this
 * test suite — every existing test in src/lib and worker/ asserts against source or runtime
 * logic directly, the same approach scripts/query-audit.mjs takes for query safety generally.
 * These tests follow that established pattern rather than introducing a new one for a single
 * component.
 */

const FEED_SOURCE = readSource('src/components/Feed.tsx');
const HOME_FEED_SOURCE = readSource('src/hooks/useHomeFeed.ts');
const STORIES_COVERFLOW_SOURCE = readSource('src/components/StoriesCoverflow.tsx');
const PUBLIC_LANDING_SOURCE = readSource('src/components/PublicLanding.tsx');

describe('Feed renders a static landing view for anonymous visitors', () => {
  it('derives an isAnonymous flag from the session', () => {
    expect(FEED_SOURCE).toMatch(/isAnonymous\s*=\s*!session/);
  });

  it('skips the sidebar data fetch entirely when anonymous', () => {
    // The sidebar moved from a useEffect (guarded by an `if (isAnonymous)
    // return;` early exit) to a useQuery in Phase 4. The guarantee is
    // unchanged — an anonymous Home render must fire zero sidebar requests —
    // but it is now expressed as the query's `enabled` gate.
    const sidebarAnchor = FEED_SOURCE.indexOf('queryKey: queryKeys.home.sidebar()');
    expect(sidebarAnchor, 'sidebar query not found').toBeGreaterThan(-1);
    const blockEnd = FEED_SOURCE.indexOf('\n  });', sidebarAnchor);
    const sidebarBlock = FEED_SOURCE.slice(sidebarAnchor, blockEnd);
    expect(sidebarBlock).toMatch(/enabled:\s*!isAnonymous\s*&&\s*!!session/);
  });

  it('disables the main feed query when anonymous', () => {
    // The feed's data lives in its hook; Feed.tsx calls it with the session.
    expect(FEED_SOURCE).toContain("useHomeFeed({ session, t, enabled: feedMode === 'text' })");
    const queryStart = HOME_FEED_SOURCE.indexOf('const query = useInfiniteQuery({');
    const queryEnd = HOME_FEED_SOURCE.indexOf('\n  });', queryStart);
    expect(queryStart, 'useInfiniteQuery call not found').toBeGreaterThan(-1);
    expect(queryEnd, 'end of useInfiniteQuery options object not found').toBeGreaterThan(queryStart);
    const queryBlock = HOME_FEED_SOURCE.slice(queryStart, queryEnd);
    expect(queryBlock).toMatch(/enabled:\s*canFetch/);
    expect(HOME_FEED_SOURCE).toMatch(/const isAnonymous = !session;/);
    expect(HOME_FEED_SOURCE).toMatch(/const canFetch = enabled && !isAnonymous;/);
    // And the Vídeos tab's own query, which stays in the component.
    const videoStart = FEED_SOURCE.indexOf('} = useInfiniteQuery({');
    const videoBlock = FEED_SOURCE.slice(videoStart, FEED_SOURCE.indexOf('\n  });', videoStart));
    expect(videoBlock).toMatch(/enabled:\s*!isAnonymous/);
  });

  it('returns the landing view before the feed/Stories render, so nothing downstream runs', () => {
    const anonymousBranch = FEED_SOURCE.indexOf('if (isAnonymous) {');
    const storiesRender = FEED_SOURCE.indexOf('<StoriesCoverflow');
    const skeletonBranch = FEED_SOURCE.indexOf('const showFeedSkeleton');
    expect(anonymousBranch, 'no anonymous branch found').toBeGreaterThan(-1);
    expect(storiesRender, 'no stories render found').toBeGreaterThan(-1);
    expect(anonymousBranch).toBeLessThan(storiesRender);
    expect(anonymousBranch).toBeLessThan(skeletonBranch);
  });

  it('the landing view links to the public legal pages and to auth, and renders no post content', () => {
    // The anonymous branch hands the whole screen to PublicLanding (Instagram's "Join" screen,
    // owner's call 2026-10-06), so the links and the no-content guarantee are read from there.
    const branchStart = FEED_SOURCE.indexOf('if (isAnonymous) {');
    const branchEnd = FEED_SOURCE.indexOf('const showFeedSkeleton');
    const anonymousBranch = FEED_SOURCE.slice(branchStart, branchEnd);
    expect(anonymousBranch).toContain('return <PublicLanding />');
    for (const route of ['/auth', '/terms', '/privacy', '/cookies', '/accessibility']) {
      expect(PUBLIC_LANDING_SOURCE).toContain(`to="${route}"`);
    }
    for (const source of [anonymousBranch, PUBLIC_LANDING_SOURCE]) {
      expect(source).not.toContain('<PostCard');
      expect(source).not.toContain('feedItems');
      expect(source).not.toMatch(/supabase|useQuery|fetch\(/);
    }
  });
});

describe('Stories are gated behind a session everywhere they are fetched', () => {
  it('StoriesCoverflow only queries turismo stories once a session exists', () => {
    expect(STORIES_COVERFLOW_SOURCE).toMatch(/enabled:\s*Boolean\(session\)/);
  });
});
