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
 */

/**
 * Bump the suffix whenever the shape of a feed item changes. The feed is
 * persisted to localStorage, so a shape change must not reuse entries written
 * by the previous shape.
 */
export const FEED_QUERY_KEY = ['feed', 'v3-with-events'] as const;

export const FEED_FRESHNESS = {
  staleTime: 60_000,
  refetchOnMount: true,
  refetchOnWindowFocus: true,
  // Mobile browsers suspend and resume constantly; regaining connectivity is the
  // other moment a frozen feed needs to catch up.
  refetchOnReconnect: true,
} as const;
