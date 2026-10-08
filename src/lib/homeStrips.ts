/**
 * The strips around the Home feed share these numbers with the Home aggregator
 * (lib/homeAggregatorClient.ts), which seeds their queries under the exact keys they read.
 * A limit that lived in one component and was repeated in another would silently split the
 * key and the seed would land nowhere.
 */

/** Enough to fill the stories coverflow several swipes deep without paging it. */
export const HOME_STRIP_LIMIT = 12;
