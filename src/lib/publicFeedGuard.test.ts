import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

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

const FEED_SOURCE = fs.readFileSync(path.join(process.cwd(), 'src/components/Feed.tsx'), 'utf8');
const STORIES_COVERFLOW_SOURCE = fs.readFileSync(
  path.join(process.cwd(), 'src/components/StoriesCoverflow.tsx'), 'utf8',
);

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
    const queryStart = FEED_SOURCE.indexOf('} = useInfiniteQuery({');
    const queryEnd = FEED_SOURCE.indexOf('\n  });', queryStart);
    expect(queryStart, 'useInfiniteQuery call not found').toBeGreaterThan(-1);
    expect(queryEnd, 'end of useInfiniteQuery options object not found').toBeGreaterThan(queryStart);
    const queryBlock = FEED_SOURCE.slice(queryStart, queryEnd);
    expect(queryBlock).toMatch(/enabled:\s*!isAnonymous/);
  });

  it('returns the landing view before the feed/Stories render, so nothing downstream runs', () => {
    const anonymousBranch = FEED_SOURCE.indexOf('if (isAnonymous) {');
    const storiesRender = FEED_SOURCE.indexOf('<Stories');
    const skeletonBranch = FEED_SOURCE.indexOf('if (isLoading) {');
    expect(anonymousBranch, 'no anonymous branch found').toBeGreaterThan(-1);
    expect(anonymousBranch).toBeLessThan(storiesRender);
    expect(anonymousBranch).toBeLessThan(skeletonBranch);
  });

  it('the landing view links to the public legal pages and to auth, and renders no post content', () => {
    const branchStart = FEED_SOURCE.indexOf('if (isAnonymous) {');
    const branchEnd = FEED_SOURCE.indexOf('if (isLoading) {');
    const landingView = FEED_SOURCE.slice(branchStart, branchEnd);
    for (const route of ['/auth', '/terms', '/privacy', '/cookies', '/accessibility']) {
      expect(landingView).toContain(`to="${route}"`);
    }
    expect(landingView).not.toContain('<PostCard');
    expect(landingView).not.toContain('feedItems');
  });
});

describe('Stories are gated behind a session everywhere they are fetched', () => {
  it('StoriesCoverflow only queries turismo stories once a session exists', () => {
    expect(STORIES_COVERFLOW_SOURCE).toMatch(/enabled:\s*Boolean\(session\)/);
  });
});
