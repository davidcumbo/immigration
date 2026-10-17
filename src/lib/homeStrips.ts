/**
 * The strips around the Home feed share these numbers with the Home aggregator
 * (lib/homeAggregatorClient.ts), which seeds their queries under the exact keys they read.
 * A limit that lived in one component and was repeated in another would silently split the
 * key and the seed would land nowhere.
 */

import type { QueryCache } from '@tanstack/react-query';
import { queryKeys } from './queryKeys';
import { QUERY_TIMING } from './queryPolicy';

/**
 * How long a block answer of the stories strip is remembered over the answers for other author
 * sets (`knownStoryBlocks`), and the oldest answer whose cleared authors may stay drawn while a new
 * author set is checked: no older than the strip's own answers are kept once nothing observes them
 * (sensitiveQueryOptions).
 */
export const LAST_CLEARANCE_MAX_AGE_MS = QUERY_TIMING.sensitiveGcTime;

/** Enough to fill the stories coverflow several swipes deep without paging it. */
export const HOME_STRIP_LIMIT = 12;

/**
 * The authors the stories strip's block answer is about — its query key — for the stories it
 * holds: every one of them, expired or not. A story expiring hides it; it does not change the
 * question, so the answer the aggregator's page seeded keeps covering the strip until the next
 * page instead of leaving it without one.
 */
export function homeStripAuthorIds(stories: ReadonlyArray<{ user_id: string }>): string[] {
  return Array.from(new Set(stories.map((story) => story.user_id))).sort();
}

/**
 * Everyone a stories-strip block answer held for `viewerId` names as blocked with the viewer —
 * whichever author set the answer was about — if it was given at or after `since`, sorted. An
 * answer is a key per author set, so the answer for the set held NOW can be older than one
 * given since about another set (a refetch brought other rows, a page seeded a third): that
 * newer block must not be undone by the older answer, nor by a ranking or a clearance from
 * before it. So both the Home aggregator's seed (hooks/useHomeFeed.ts) and the strip's draw
 * (components/StoriesCoverflow.tsx, lib/storiesStrip.ts) hide whoever this names. It only adds
 * blocks: hiding more is safe, and the strip's next answer outlives it.
 *
 * The bound after an unblock (accepted): an author a seed's answer named stays out until that
 * answer is LAST_CLEARANCE_MAX_AGE_MS (five minutes) old, and returns with the next first page
 * after that window — on the stories strip and in the Shorts row alike.
 */
export function knownStoryBlocks(cache: QueryCache, viewerId: string | null | undefined, since: number): string[] {
  if (!viewerId) return [];
  const known = new Set<string>();
  for (const query of cache.findAll({ queryKey: queryKeys.recommendations.blockedAmongScope(viewerId, 'stories') })) {
    const { data, dataUpdatedAt } = query.state;
    if (!(data instanceof Set) || dataUpdatedAt < since) continue;
    data.forEach((id) => { if (typeof id === 'string') known.add(id); });
  }
  return [...known].sort();
}

/**
 * The longest a strip waits for the feed's first answer before it asks for its own data, when
 * nothing is known yet about the Home aggregator (hooks/useHomeStripsGate.ts; a page it is known
 * to serve is held for as long as a page may take, HOME_PAGE_TIMEOUT_MS). The stories strip's
 * own skeleton deadline only starts once this wait is over, and it never draws a held story
 * whose author no block check has cleared, unless the ranker vouched for it
 * (lib/storiesStrip.ts) — so waiting here can delay the strip, never make it draw something
 * unchecked.
 */
export const HOME_STRIPS_WAIT_MS = 1200;
