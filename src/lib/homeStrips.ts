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
 * (hooks/useHomeStripsGate.ts). The same 1.2 s the stories strip already holds its skeleton for,
 * so a strip that does end up fetching on its own starts exactly when its held copy is drawn.
 */
export const HOME_STRIPS_WAIT_MS = 1200;
