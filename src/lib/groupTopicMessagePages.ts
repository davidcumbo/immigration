/**
 * How a group topic chat opens and pages its history.
 *
 * Opening paints the newest few bubbles first, then quietly prepends a short
 * burst schedule so the room feels alive without mounting a full page. Anything
 * older waits for the reader to scroll up.
 */

/** Newest bubbles on the first paint of a topic. */
export const GROUP_TOPIC_OPEN_FIRST = 3;

/**
 * Auto-prefetched older pages right after open (newest → older), before the
 * reader has to scroll. Each entry is one network page.
 */
export const GROUP_TOPIC_OPEN_BURSTS = [2, 2, 2, 2] as const;

/** After the open cadence, each scroll-up page. */
export const GROUP_MESSAGE_PAGE_SIZE = 8;

/** Full open schedule: first paint, then the auto bursts. */
export function groupTopicOpenSchedule(): number[] {
  return [GROUP_TOPIC_OPEN_FIRST, ...GROUP_TOPIC_OPEN_BURSTS];
}
