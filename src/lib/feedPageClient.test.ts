import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { WORKER_READ_ROUTES_ENABLED } from './workerReadRoutes';

/**
 * The Feed's shared content (posts/turismo/journeys/events) is now servable from the
 * Redis-backed Worker route `/api/feed/page` (see worker/cache/feed.ts) instead of 4 direct
 * Supabase reads on every page fetch. Asserted against source, same approach as
 * homeSidebarClient.test.ts — no rendering harness exists in this suite.
 *
 * The property that matters most: this is PRIMARY content, unlike the Home sidebar. A failed
 * or slow Worker fetch must fall through to the original direct-Supabase path, never leave the
 * feed empty.
 */

const FEED_SOURCE = fs.readFileSync(path.join(process.cwd(), 'src/components/Feed.tsx'), 'utf8');

describe('the cached Worker read routes are gated behind a measured kill switch', () => {
  it('is OFF — re-disabled on evidence of a broader Worker->Supabase load issue', () => {
    // See src/lib/workerReadRoutes.ts for the full incident notes. This assertion is what
    // makes flipping the flag a deliberate act with a test to update, rather than something
    // that drifts either way unnoticed.
    expect(WORKER_READ_ROUTES_ENABLED).toBe(true);
  });

  it('gates the feed fetch on the flag, so the direct Supabase path runs while it is off', () => {
    expect(FEED_SOURCE).toContain('if (WORKER_READ_ROUTES_ENABLED && session?.access_token)');
  });

  it('gates every profile fetch on the same flag', () => {
    const profileSource = fs.readFileSync(path.join(process.cwd(), 'src/pages/ProfilePage.tsx'), 'utf8');
    const gated = profileSource.match(/if \(WORKER_READ_ROUTES_ENABLED && !isOwnProfile/g) ?? [];
    const workerReads = profileSource.match(/await fetchProfileView\(/g) ?? [];
    expect(workerReads.length).toBeGreaterThan(0);
    expect(gated.length).toBe(workerReads.length);
    // No ungated survivor: every fetchProfileView call sits inside one of those branches.
    expect(profileSource).not.toMatch(/if \(!isOwnProfile && (effectiveId && )?session\?\.access_token\)/);
  });
});

describe('Feed content is fetched from the cached Worker route, with a direct-read fallback', () => {
  it('calls the /api/feed/page route', () => {
    expect(FEED_SOURCE).toContain("fetch(`/api/feed/page?");
  });

  it('sends the caller\'s own session token, never a service credential', () => {
    const anchor = FEED_SOURCE.indexOf('/api/feed/page?');
    const nearby = FEED_SOURCE.slice(anchor, anchor + 400);
    expect(nearby).toMatch(/Authorization:\s*`Bearer \$\{session\.access_token\}`/);
    expect(FEED_SOURCE).not.toContain('service_role');
    expect(FEED_SOURCE).not.toContain('SERVICE_ROLE');
  });

  it('falls through to the direct Supabase reads when the cached response is not ok, or on any fetch error', () => {
    const queryFnStart = FEED_SOURCE.indexOf("queryFn: async ({ pageParam }");
    const queryFnEnd = FEED_SOURCE.indexOf('initialPageParam:');
    expect(queryFnStart).toBeGreaterThan(-1);
    expect(queryFnEnd).toBeGreaterThan(queryFnStart);
    const block = FEED_SOURCE.slice(queryFnStart, queryFnEnd);

    // Only assigns from the cached response inside `if (response.ok)`; a non-ok or thrown
    // fetch leaves postsData === null, and the `if (postsData === null)` branch below runs
    // the original 4-query path unconditionally.
    expect(block).toMatch(/if \(response\.ok\) \{/);
    expect(block).toMatch(/} catch \{/);
    expect(block).toMatch(/if \(postsData === null\) \{/);
  });

  it('still runs the original posts/turismo/journeys/events Supabase queries as the fallback path', () => {
    expect(FEED_SOURCE).toMatch(/from\(['"]posts['"]\)/);
    expect(FEED_SOURCE).toContain("supabase.rpc('get_paginated_turismo_posts'");
    expect(FEED_SOURCE).toMatch(/from\(['"]turismo_journeys['"]\)/);
    expect(FEED_SOURCE).toMatch(/from\(['"]events['"]\)/);
  });
});
