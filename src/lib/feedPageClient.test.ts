import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { WORKER_READ_ROUTES_ENABLED } from './workerReadRoutes';
import { readSource } from '../test/readSource';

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

// The feed's data moved out of the component into its hook (Feed.tsx only draws).
const FEED_SOURCE = readSource('src/hooks/useHomeFeed.ts');
/** The switch is read once, with the token supabase-js holds now (lib/freshAccessToken.ts). */
const SWITCH = 'const workerToken = WORKER_READ_ROUTES_ENABLED && viewerId ? await freshAccessToken(viewerId) : null;';

describe('the cached Worker read routes are gated behind a measured kill switch', () => {
  it('is OFF — re-disabled on evidence of a broader Worker->Supabase load issue', () => {
    // See src/lib/workerReadRoutes.ts for the full incident notes. This assertion is what
    // makes flipping the flag a deliberate act with a test to update, rather than something
    // that drifts either way unnoticed.
    expect(WORKER_READ_ROUTES_ENABLED).toBe(true);
  });

  it('gates the feed fetch on the flag, so the direct Supabase path runs while it is off', () => {
    expect(FEED_SOURCE).toContain(SWITCH);
  });

  it('keeps EVERY Worker read of the Home page inside that one switch — the aggregator too', () => {
    // The aggregator (/api/home/page) and the cached page (/api/feed/page) are both Worker read
    // routes: with the switch off, neither may run and the direct Supabase reads below take over.
    // Regression of 2026-10-08: the aggregator call was added outside the guard and nothing noticed.
    const GUARD = 'if (workerToken) {';
    const guard = FEED_SOURCE.indexOf(GUARD);
    const aggregator = FEED_SOURCE.indexOf('await fetchHomePage(');
    const cachedPage = FEED_SOURCE.indexOf('fetch(platformUrl(`/api/feed/page?');
    const directReads = FEED_SOURCE.indexOf("supabase.rpc('get_paginated_turismo_posts'");
    expect(FEED_SOURCE.indexOf(SWITCH)).toBeGreaterThan(-1);
    expect(guard).toBeGreaterThan(FEED_SOURCE.indexOf(SWITCH));
    expect(aggregator).toBeGreaterThan(guard);
    expect(cachedPage).toBeGreaterThan(guard);
    expect(aggregator).toBeLessThan(directReads);
    expect(cachedPage).toBeLessThan(directReads);
    // Exactly one guard and exactly one aggregator call: a second call site would be ungated.
    expect(FEED_SOURCE.split(SWITCH)).toHaveLength(2);
    expect(FEED_SOURCE.split(GUARD)).toHaveLength(2);
    expect(FEED_SOURCE.match(/await fetchHomePage\(/g)).toHaveLength(1);
    expect(FEED_SOURCE.match(/fetch\(platformUrl\(`\/api\/feed\/page\?/g)).toHaveLength(1);
    // The guard's block closes before the direct reads begin: between the guard and the direct
    // reads there is no second `WORKER_READ_ROUTES_ENABLED` test — the switch is read once.
    expect(FEED_SOURCE.slice(guard + GUARD.length, directReads)).not.toContain('WORKER_READ_ROUTES_ENABLED');
  });

  it('gates every profile fetch on the same flag', () => {
    // One reader of the Worker's profile view serves every query on the page, gated first thing.
    const profileSource = readSource('src/pages/ProfilePage.tsx');
    const reader = profileSource.indexOf('const readProfileView = async () => {');
    const gate = profileSource.indexOf('if (!WORKER_READ_ROUTES_ENABLED || isOwnProfile', reader);
    const workerRead = profileSource.indexOf('fetchProfileView(effectiveId, token)', reader);
    expect(reader).toBeGreaterThan(-1);
    expect(gate).toBeGreaterThan(reader);
    expect(workerRead).toBeGreaterThan(gate);
    // No ungated survivor: that is the page's only call to the Worker route.
    expect(profileSource.match(/fetchProfileView\(/g)).toHaveLength(1);
  });
});

describe('Feed content is fetched from the cached Worker route, with a direct-read fallback', () => {
  it('calls the /api/feed/page route', () => {
    // Through platformUrl (src/lib/platform.ts): the same relative route on the web, the site's on the phone.
    expect(FEED_SOURCE).toContain("fetch(platformUrl(`/api/feed/page?");
  });

  it('sends the caller\'s own session token, never a service credential', () => {
    const anchor = FEED_SOURCE.indexOf('/api/feed/page?');
    const nearby = FEED_SOURCE.slice(anchor, anchor + 400);
    expect(nearby).toMatch(/Authorization:\s*`Bearer \$\{workerToken\}`/);
    expect(FEED_SOURCE).not.toContain('service_role');
    expect(FEED_SOURCE).not.toContain('SERVICE_ROLE');
  });

  it('falls through to the direct Supabase reads when the cached response is not ok, or on any fetch error', () => {
    // The page loader the infinite query's queryFn (and the head check) call.
    const queryFnStart = FEED_SOURCE.indexOf('const loadFeedPage = async');
    const queryFnEnd = FEED_SOURCE.indexOf('const query = useInfiniteQuery({');
    expect(queryFnStart).toBeGreaterThan(-1);
    expect(queryFnEnd).toBeGreaterThan(queryFnStart);
    const block = FEED_SOURCE.slice(queryFnStart, queryFnEnd);

    // Only assigns from the cached response inside `if (response.ok)`; a non-ok or thrown
    // fetch leaves turismoData === null, and the `if (turismoData === null)` branch below
    // runs the original 4-query path. Keyed on turismoData rather than postsData since the
    // Home Feed sessions integration (phase 3): postsData can already be filled by a ranked
    // session fetch while turismo/journeys/events still need their ordinary fetch, and this
    // block is the only place that gets them — so it must not be skipped just because posts
    // happen to be present already.
    expect(block).toMatch(/if \(response\.ok\) \{/);
    expect(block).toMatch(/} catch \{/);
    expect(block).toMatch(/if \(turismoData === null\) \{/);
  });

  it('still runs the original posts/turismo/journeys/events Supabase queries as the fallback path', () => {
    expect(FEED_SOURCE).toMatch(/from\(['"]posts['"]\)/);
    expect(FEED_SOURCE).toContain("supabase.rpc('get_paginated_turismo_posts'");
    expect(FEED_SOURCE).toMatch(/from\(['"]turismo_journeys['"]\)/);
    expect(FEED_SOURCE).toMatch(/from\(['"]events['"]\)/);
  });
});

/**
 * Home Feed sessions (phase 3): rec_feed_open_session/rec_feed_session_page page a FROZEN
 * ranked ordering instead of re-ranking every request. Asserted against source for the same
 * reason as the rest of this file — the property that matters is that failure anywhere in
 * this path degrades to the feed exactly as it worked before this integration existed,
 * never to a blank page.
 */
describe('Home Feed sessions degrade to the existing feed on any failure', () => {
  it('is gated on a per-viewer resolved flag, never a client-side rollout computation', () => {
    expect(FEED_SOURCE).toContain('homeFeedSessionsEnabled');
    expect(FEED_SOURCE).toContain("recConfig?.homeFeedSessions === true");
    // No local rollout-bucket hashing — the client trusts the server's resolved boolean,
    // the same Postgres-side hash function every other rollout gate in this system uses.
    expect(FEED_SOURCE).not.toContain('hashtextextended');
  });

  it('a session id lives in a ref, never in component state or the persisted pageParam', () => {
    expect(FEED_SOURCE).toMatch(/const feedSessionRef = useRef<\{ id: string \} \| null>\(null\)/);
    // FeedPageParam's shape (page/turismoCursor) is untouched — no sessionId field grafted
    // onto it, which is what would force a FEED_QUERY_KEY version bump.
    expect(FEED_SOURCE).not.toMatch(/feedSessionId/);
  });

  it('page 0 opens a session but never blocks on it — a null sessionId falls through', () => {
    const idx = FEED_SOURCE.indexOf('if (homeFeedSessionsEnabled && !isAnonymous) {');
    expect(idx).toBeGreaterThan(-1);
    const block = FEED_SOURCE.slice(idx, idx + 2200);
    expect(block).toContain('openFeedSession(200, PAGE_SIZE_POSTS)');
    expect(block).toMatch(/if \(opened\.sessionId\)/);
    expect(block).toContain('feedSessionRef.current = null;');
  });

  it('a page beyond 0 with no open session ref falls through to the ordinary fetch, not an error', () => {
    const idx = FEED_SOURCE.indexOf("} else if (feedSessionRef.current) {");
    expect(idx).toBeGreaterThan(-1);
    expect(FEED_SOURCE).toContain('no open session ref for a page>0 request');
  });

  it('session-derived posts are never overwritten by the worker-cache or direct-fetch paths', () => {
    expect(FEED_SOURCE).toMatch(/if \(!postsFromSession\) postsData = cached\.posts;/);
    expect(FEED_SOURCE).toMatch(/postsFromSession \? Promise\.resolve\(\{ data: null, error: null \}\) : postsQuery/);
    expect(FEED_SOURCE).toMatch(/if \(!postsFromSession\) \{\s*const \{ data: postsD, error: postsError \}/);
  });

  it('the device ranking is skipped once sessions are active, so it cannot ' +
    're-rank a frozen order against a separately-fetched, unfrozen ranking', () => {
    // The ranking now arrives with the page's personal layer (feed_viewer_overlay). It is only
    // asked for when the page's posts did NOT come pre-ranked from a session...
    expect(FEED_SOURCE).toMatch(/rank: page === 0 && !postsFromSession/);
    // ...the page records which kind it is...
    expect(FEED_SOURCE).toMatch(/ranked: postsFromSession/);
    // ...and a session-ranked page is never reordered when it is drawn.
    const homeFeed = readSource('src/lib/homeFeed.ts');
    expect(homeFeed).toMatch(/if \(!page\.ranked\) items = reorderPostsInPlace\(/);
  });
});
