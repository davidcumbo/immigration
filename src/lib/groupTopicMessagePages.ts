/**
 * How a group topic chat opens and pages its history.
 *
 * WhatsApp-class open: one bounded newest window, one React paint, pin once to
 * the bottom. Cascading auto-prepends on open (3 then 2+2+2+2) made the bubble
 * column thrash — cards jumping while scrollTop was restored after each prepend.
 * Older history waits for the reader to scroll up.
 */

/** Newest bubbles on the first (and only) paint when a topic opens. */
export const GROUP_TOPIC_OPEN_FIRST = 8;

/**
 * No silent auto-prefetches after open. Kept as an empty schedule so call sites
 * and tests can still name the open cadence explicitly.
 */
export const GROUP_TOPIC_OPEN_BURSTS = [] as const;

/** After open, each scroll-up page. */
export const GROUP_MESSAGE_PAGE_SIZE = 8;

/** Full open schedule: a single first paint (bursts empty by design). */
export function groupTopicOpenSchedule(): number[] {
  return [GROUP_TOPIC_OPEN_FIRST, ...GROUP_TOPIC_OPEN_BURSTS];
}
