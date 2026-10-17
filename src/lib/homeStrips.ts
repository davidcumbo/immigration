/**
 * The strips around the Home feed share these numbers with the Home aggregator
 * (lib/homeAggregatorClient.ts), which seeds their queries under the exact keys they read.
 * A limit that lived in one component and was repeated in another would silently split the
 * key and the seed would land nowhere.
 */

import { QUERY_TIMING } from './queryPolicy';

/**
 * How long an account a stories block answer named keeps counting over any answer given after it
 * (lib/recommendations/blocking.ts knownBlockedAt: the accepted bound after an unblock), and the
 * oldest answer whose clearance may stay drawn while a new author set is checked: no older than the
 * strip's own answers are kept once nothing observes them (sensitiveQueryOptions).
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
 * The longest a strip waits for the feed's first answer before it asks for its own data, when
 * nothing is known yet about the Home aggregator (hooks/useHomeStripsGate.ts; a page it is known
 * to serve is held for as long as a page may take, HOME_PAGE_TIMEOUT_MS). The stories strip's
 * own skeleton deadline only starts once this wait is over, and it never draws a held story
 * whose author no block check has cleared, unless the ranker vouched for it
 * (lib/storiesStrip.ts) — so waiting here can delay the strip, never make it draw something
 * unchecked.
 */
export const HOME_STRIPS_WAIT_MS = 1200;
