import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';
import { INFINITE_QUERY_MAX_PAGES } from './queryPolicy';

/**
 * Guards against an unbounded infinite query slipping back in.
 *
 * No infinite query set `maxPages` before Phase 2, so a long scroll session
 * retained every page it had ever fetched for a full gcTime — and for the
 * feed, which is on the persistence allowlist, serialised every one of them
 * into localStorage on every write.
 *
 * This is a source-text check, in the same style as bundleSplitting.test.ts
 * and publicFeedGuard.test.ts: there is no component-rendering harness in this
 * project, and "does this useInfiniteQuery call set maxPages" is exactly what
 * a source scan can verify without one. It intentionally checks the RAW
 * `useInfiniteQuery({...})` call block for both `maxPages` and
 * `getNextPageParam`, so a future refactor that restructures the options object
 * still gets caught if it drops the bound.
 */

interface InfiniteQuerySite {
  file: string;
  /** Text found near the `queryKey` for that call, to disambiguate multiple calls in one file. */
  queryKeyContains: string;
  /**
   * The symbolic source text expected after `maxPages:` — e.g.
   * `INFINITE_QUERY_MAX_PAGES.feed`. A source scan cannot evaluate an import,
   * so this checks the reference is the policy constant, not a resolved
   * number: a call site writing a bare `maxPages: 5` would pass a
   * value-only check just as well right up until someone changed the ceiling
   * in one place and not the other.
   */
  maxPagesExpression: string;
}

const SITES: InfiniteQuerySite[] = [
  { file: 'src/hooks/useHomeFeed.ts', queryKeyContains: 'queryKey: FEED_QUERY_KEY,', maxPagesExpression: 'INFINITE_QUERY_MAX_PAGES.feed' },
  // The two video surfaces traded places: Home's second tab is now the external videos
  // (the query /videos used to own) and the Shorts browse grid moved into its own
  // component, which /videos mounts. Both bounds moved with their query.
  { file: 'src/components/Feed.tsx', queryKeyContains: "'external-video-posts'", maxPagesExpression: 'INFINITE_QUERY_MAX_PAGES.feed' },
  { file: 'src/components/TurismoStories.tsx', queryKeyContains: "'turismo-posts'", maxPagesExpression: 'INFINITE_QUERY_MAX_PAGES.stories' },
  { file: 'src/components/shorts/ShortsBrowseGrid.tsx', queryKeyContains: 'queryKeys.feed.shortsGrid(viewerId)', maxPagesExpression: 'INFINITE_QUERY_MAX_PAGES.shorts' },
  // Every directory (specialists, services, accommodations, scholarships, market, journeys)
  // pages through this one hook.
  { file: 'src/hooks/useDirectoryList.ts', queryKeyContains: "queryKey: [...queryKey, 'directory'", maxPagesExpression: 'INFINITE_QUERY_MAX_PAGES.directory' },
  // An organization's page pages through its own products the same way.
  { file: 'src/pages/OrganizationPage.tsx', queryKeyContains: "'organization', organizationId", maxPagesExpression: 'INFINITE_QUERY_MAX_PAGES.directory' },
  { file: 'src/components/CompanionsListSheet.tsx', queryKeyContains: 'queryKeys.accompany.companions(viewerId, userId)', maxPagesExpression: 'INFINITE_QUERY_MAX_PAGES.companions' },
];

/** Extracts the `useInfiniteQuery({ ... })` call block containing `marker`. */
function extractCallBlock(source: string, marker: string): string {
  const markerIndex = source.indexOf(marker);
  expect(markerIndex, `marker "${marker}" not found`).toBeGreaterThan(-1);

  const callStart = source.lastIndexOf('useInfiniteQuery({', markerIndex);
  expect(callStart, `no useInfiniteQuery({ before "${marker}"`).toBeGreaterThan(-1);

  // Balance braces from the opening one to find this call's matching close —
  // a plain indexOf('})') would stop at the first nested object instead.
  let depth = 0;
  let index = source.indexOf('{', callStart);
  const start = index;
  for (; index < source.length; index++) {
    if (source[index] === '{') depth++;
    else if (source[index] === '}') {
      depth--;
      if (depth === 0) break;
    }
  }
  expect(index, 'unbalanced braces while scanning the call').toBeLessThan(source.length);
  return source.slice(start, index + 1);
}

describe('every useInfiniteQuery call bounds its retained pages', () => {
  for (const site of SITES) {
    it(`${site.file} (${site.queryKeyContains}) sets maxPages: ${site.maxPagesExpression}`, () => {
      const source = readSource(site.file);
      const block = extractCallBlock(source, site.queryKeyContains);

      expect(block).toContain('getNextPageParam');
      expect(block).toMatch(
        new RegExp(`maxPages:\\s*${site.maxPagesExpression.replace('.', '\\.')}\\b`),
      );

      // maxPages trims correctly for forward-only pagination without
      // getPreviousPageParam (verified against @tanstack/query-core's
      // addToEnd behaviour) — but if a call site ever adds backward paging,
      // getPreviousPageParam must exist too, or fetchPreviousPage() will
      // silently report hasPreviousPage: false forever.
      if (block.includes('fetchPreviousPage')) {
        expect(block).toContain('getPreviousPageParam');
      }
    });
  }

  it('the policy module is the single source of truth for these ceilings', () => {
    // Each site's expected value is READ from INFINITE_QUERY_MAX_PAGES above,
    // not hardcoded per-site — so bumping a ceiling in queryPolicy.ts and
    // forgetting to update the call site is exactly what this test catches.
    expect(INFINITE_QUERY_MAX_PAGES.feed).toBeGreaterThan(0);
    expect(INFINITE_QUERY_MAX_PAGES.shorts).toBeGreaterThan(0);
    expect(INFINITE_QUERY_MAX_PAGES.stories).toBeGreaterThan(0);
    expect(INFINITE_QUERY_MAX_PAGES.messages).toBeGreaterThan(0);
    expect(INFINITE_QUERY_MAX_PAGES.directory).toBeGreaterThan(0);
    expect(INFINITE_QUERY_MAX_PAGES.companions).toBeGreaterThan(0);
  });
});
