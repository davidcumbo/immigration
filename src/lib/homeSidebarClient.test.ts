import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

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

const FEED_SOURCE = fs.readFileSync(path.join(process.cwd(), 'src/components/Feed.tsx'), 'utf8');

function sidebarEffectBlock(): string {
  const start = FEED_SOURCE.indexOf('const fetchSidebarData = async () => {');
  const end = FEED_SOURCE.indexOf('fetchSidebarData();', start);
  expect(start, 'fetchSidebarData not found').toBeGreaterThan(-1);
  expect(end, 'end of fetchSidebarData not found').toBeGreaterThan(start);
  return FEED_SOURCE.slice(start, end);
}

describe('Home sidebar is fetched from the cached Worker route, not 4 direct Supabase reads', () => {
  it('calls the /api/home/sidebar route', () => {
    expect(sidebarEffectBlock()).toContain("fetch('/api/home/sidebar'");
  });

  it('sends the caller\'s own session token, never a service credential', () => {
    const block = sidebarEffectBlock();
    expect(block).toMatch(/Authorization:\s*`Bearer \$\{session\.access_token\}`/);
    expect(block).not.toContain('service_role');
    expect(block).not.toContain('SERVICE_ROLE');
  });

  it('no longer queries blog_posts/jobs/accommodations/business_profiles directly for the sidebar', () => {
    const block = sidebarEffectBlock();
    expect(block).not.toMatch(/supabase\s*\.from\(['"](blog_posts|jobs|accommodations|business_profiles)['"]\)/);
  });

  it('a failed or network-error sidebar fetch cannot throw into the effect (fail-open)', () => {
    const block = sidebarEffectBlock();
    // .catch(() => null) on the fetch itself, plus the outer try/catch already covers a
    // non-network throw (a malformed response body, etc.) — both paths degrade to the
    // fallback content already handled below in the same function.
    expect(block).toMatch(/\.catch\(\(\)\s*=>\s*null\)/);
  });
});

describe('the sidebar never gates the primary feed skeleton', () => {
  it('isLoading (from the main useInfiniteQuery) is not derived from loadingSidebar', () => {
    const skeletonBranch = FEED_SOURCE.indexOf('if (isLoading) {');
    const skeletonBranchEnd = FEED_SOURCE.indexOf('\n  }', skeletonBranch);
    expect(skeletonBranch).toBeGreaterThan(-1);
    const block = FEED_SOURCE.slice(skeletonBranch, skeletonBranchEnd);
    expect(block).not.toContain('loadingSidebar');
  });

  it('the sidebar effect and the main feed query are declared as separate hooks', () => {
    // \r?\n rather than a literal newline: this file may be checked out with CRLF line endings.
    expect(FEED_SOURCE).toMatch(/useEffect\(\(\) => \{\r?\n\s*if \(isAnonymous\) return;\r?\n\s*const fetchSidebarData/);
    const sidebarEffectStart = FEED_SOURCE.search(/if \(isAnonymous\) return;\r?\n\s*const fetchSidebarData/);
    const mainQueryStart = FEED_SOURCE.indexOf('} = useInfiniteQuery({');
    expect(sidebarEffectStart).toBeGreaterThan(-1);
    expect(mainQueryStart).toBeGreaterThan(sidebarEffectStart);
  });
});
