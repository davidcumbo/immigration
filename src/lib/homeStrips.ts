/**
 * The strips around the Home feed share these numbers with the Home aggregator
 * (lib/homeAggregatorClient.ts), which seeds their queries under the exact keys they read.
 * A limit that lived in one component and was repeated in another would silently split the
 * key and the seed would land nowhere.
 */

/** Enough to fill the stories coverflow several swipes deep without paging it. */
export const HOME_STRIP_LIMIT = 12;

/**
 * The longest a strip waits for the feed's first answer before it asks for its own data
 * (hooks/useHomeStripsGate.ts). The stories strip's own skeleton deadline only starts once this
 * wait is over, and it never draws a held story whose author no block check has cleared, unless
 * the ranker vouched for it (components/StoriesCoverflow.tsx) — so waiting here can delay the
 * strip, never make it draw something unchecked.
 */
export const HOME_STRIPS_WAIT_MS = 1200;
