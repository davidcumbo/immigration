import { QUERY_TIMING } from './queryPolicy';

/**
 * Identity and freshness policy for the home feed query.
 *
 * Kept in its own module so the policy can be asserted without mounting Feed.tsx
 * (see feedQuery.test.ts). The failure mode it guards against is silent: nothing
 * errors, the feed just quietly stops showing new posts on one device.
 *
 * The global query defaults (queryClient.ts) switch every automatic refetch off,
 * and the client is wrapped in PersistQueryClientProvider, which writes the cache
 * to localStorage and restores it on the next visit. For reference data that
 * combination is right. For the feed it meant the query ran *once per device,
 * ever*: the restored snapshot satisfied the observer on mount, refetchOnMount:
 * false declined to revalidate it, and the only invalidation in the codebase
 * fires when you publish from your own profile page. So a phone whose snapshot
 * predated a post could never show that post while the same account on a desktop
 * showed it fine — and reloading didn't help, because the reload restored the
 * same snapshot.
 *
 * The overrides below keep the instant paint from the snapshot and revalidate
 * behind it. staleTime caps the rate at one request per minute, so navigating
 * away and back doesn't re-query.
 *
 * Since v6 the feed's own query does not use them: refetching an infinite query
 * re-requests every page it holds and replaces them under the reader, so the
 * feed checks its first page instead (hooks/useHomeFeed.ts). FEED_FRESHNESS
 * stays the policy of the surfaces around it — the stories strip, the Shorts
 * row and the Vídeos tab.
 */

/**
 * Bump the suffix whenever the shape of a feed item OR of the page param
 * changes. The feed is persisted to localStorage, so a shape change must not
 * reuse entries written by the previous shape.
 *
 * v3 -> v4 was exactly that mistake, and it is worth recording because the
 * symptom was so disproportionate to the cause: pageParam changed from a bare
 * number to an object, the key was NOT bumped, and every returning visitor's
 * restored cache still held numeric pageParams. Destructuring `{ page }` out
 * of a number yields undefined, `.range(NaN, NaN)` is rejected by PostgREST,
 * the query throws, and the feed renders completely empty — with no error
 * shown, because a thrown query just leaves `data` undefined.
 *
 * v4 -> v5: post items stopped carrying REAL isStamped/isReposted/isSaved
 * values — they are now always `false` as fetched, corrected client-side by a
 * separate, viewer-scoped, NEVER-persisted query (queryKeys.feedInteractions,
 * Feed.tsx) merged in at render. The old shape was structurally identical
 * (same fields, same booleans) so an unbumped key would not have crashed on
 * hydration the way v3->v4 did — but it would have let a persisted snapshot
 * keep showing a PREVIOUS account's real like/save/repost state after an
 * account switch on a shared device, if that switch's cache purge ever failed
 * to run for any reason. The purge is still the primary defence; the bump is
 * the same belt-and-braces the version suffix exists for at all.
 *
 * v5 -> v6: a page carries `fetchedAt`/`generation`/`ranked` (see lib/homeFeed.ts), the page
 * param carries the generation it continues, and pages no longer arrive pre-filtered for the
 * viewer's blocks — posts carry `authorUserId` and the filter runs when the page is drawn, so
 * the persisted page is the same for every account.
 */
export const FEED_QUERY_KEY = ['feed', 'v6-stable-view'] as const;

/** The most pages of the feed written to the device: the first screens, not a whole long scroll. */
export const PERSISTED_FEED_PAGES = 5;

/**
 * Whether the feed query's data may be written to the device: only while every page it holds is
 * the shared page (HomeFeedPage.shared, set in hooks/useHomeFeed.ts). A page the Home aggregator
 * served is THIS viewer's ranked selection, without the authors they blocked or muted; on disk it
 * would tell both. Fails closed: data of any other shape, or a page without the flag (written by
 * an older build), is never persisted.
 *
 * What changes on a cold open: a viewer whose last feed was personal has no snapshot from the last
 * visit to fall back on behind the skeleton (SNAPSHOT_DEADLINE_MS) and waits for the fresh first
 * page — one request, the aggregator's. A viewer of the shared page keeps the fallback. Nothing
 * else changes: within a visit the feed is held in memory as before.
 */
export function holdsOnlySharedFeedPages(data: unknown): boolean {
  if (typeof data !== 'object' || data === null || !('pages' in data)) return false;
  const { pages } = data;
  return Array.isArray(pages) && pages.length > 0 && pages.length <= PERSISTED_FEED_PAGES && pages.every(
    (page: unknown) => typeof page === 'object' && page !== null && 'shared' in page && page.shared === true,
  );
}

/**
 * `page` drives the three offset-paginated sources (posts/journeys/events);
 * `turismoCursor` drives the keyset-paginated turismo RPC.
 *
 * Both are carried in the page param itself rather than a plain number plus a
 * side-channel ref, so getNextPageParam derives the next page's params from
 * the CURRENT page's own returned data every time — including when React Query
 * refetches an already-fetched page (FEED_FRESHNESS enables that), which a ref
 * would get out of sync with.
 */
export interface FeedPageParam {
  page: number;
  turismoCursor: string | null;
  /**
   * The first page's fetch stamp, for every page after it: which feed this page continues.
   * Absent on the first page, which starts a generation of its own.
   */
  generation?: number;
  /**
   * The Home aggregator's opaque cursor for this page (lib/homeAggregatorClient.ts), when the
   * previous page was served by it. Absent on the first page and on any page of a feed the
   * aggregator did not serve, which then loads the way it always did.
   */
  aggregatorCursor?: string | null;
}

export const INITIAL_FEED_PAGE_PARAM: FeedPageParam = { page: 0, turismoCursor: null };

/**
 * Coerces whatever the persisted cache hands back into a usable page param.
 *
 * Versioning FEED_QUERY_KEY is the real defence (a bumped key is simply never
 * matched against old entries), and this is the belt to that pair of braces:
 * the versioning step is a convention a human has to remember, it was missed
 * once, and the cost of missing it was a silently blank feed for every
 * returning user. Falling back to page 0 shows the top of the feed, which is
 * always better than showing nothing.
 */
export function normalizeFeedPageParam(raw: unknown): FeedPageParam {
  // Legacy shape: the bare page number used up to and including v3.
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return { page: raw, turismoCursor: null };
  }
  if (raw && typeof raw === 'object') {
    const { page, turismoCursor, generation, aggregatorCursor } = raw as Partial<FeedPageParam>;
    const normalized: FeedPageParam = {
      page: typeof page === 'number' && Number.isFinite(page) ? page : 0,
      turismoCursor: typeof turismoCursor === 'string' ? turismoCursor : null,
    };
    if (typeof generation === 'number' && Number.isFinite(generation)) normalized.generation = generation;
    if (typeof aggregatorCursor === 'string' && aggregatorCursor.length > 0 && aggregatorCursor.length <= 512) {
      normalized.aggregatorCursor = aggregatorCursor;
    }
    return normalized;
  }
  return { ...INITIAL_FEED_PAGE_PARAM };
}

export const FEED_FRESHNESS = {
  staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
  refetchOnMount: true,
  // Focus changes are noisy on mobile and must not fan out database reads.
  refetchOnWindowFocus: false,
  // Mobile browsers suspend and resume constantly; regaining connectivity is the
  // other moment a frozen feed needs to catch up.
  refetchOnReconnect: true,
} as const;
