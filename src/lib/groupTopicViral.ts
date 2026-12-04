/**
 * Platform virality for group themes on the Home Feed.
 *
 * A topic with few messages is pushed platform-wide so people open the chat and
 * write. As the thread fills, the boost fades. Membership and affinity from
 * feed_group_topics stay the primary score — this term only adds to them.
 *
 * Mirrored in supabase/migrations/20261204160000_feed_group_topics.sql.
 */

/** Floor of messages at which the viral boost reaches zero. */
export const TOPIC_VIRAL_MESSAGE_CAP = 30;

/** Boost at zero messages (below membership's 1000; above bare affinity). */
export const TOPIC_VIRAL_MAX = 420;

/** Points lost per message exchanged in the topic. */
export const TOPIC_VIRAL_PER_MESSAGE = TOPIC_VIRAL_MAX / TOPIC_VIRAL_MESSAGE_CAP;

/**
 * How hard a sparse thread is pushed across the platform.
 * Non-finite / negative counts are treated as zero (still viral).
 */
export function topicViralBoost(messageCount: unknown): number {
  const n = typeof messageCount === 'number' && Number.isFinite(messageCount)
    ? Math.max(0, Math.floor(messageCount))
    : 0;
  return Math.max(0, Math.round(TOPIC_VIRAL_MAX - n * TOPIC_VIRAL_PER_MESSAGE));
}

/** True while the boost is still meaningful (under the message cap). */
export function topicIsViral(messageCount: unknown): boolean {
  return topicViralBoost(messageCount) > 0;
}
