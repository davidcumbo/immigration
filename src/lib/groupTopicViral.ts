/**
 * Platform virality for group themes on the Home Feed.
 *
 * Two additive terms (membership / affinity stay primary in feed_group_topics):
 * 1. Sparse: few messages → push so people open the chat and write; fades as it fills.
 * 2. Conversation heat: recent messages keep an active thread viral for the platform.
 *
 * Mirrored in supabase/migrations/20261204173000_feed_group_topics_conversation_viral.sql.
 */

/** Floor of messages at which the sparse boost reaches zero. */
export const TOPIC_VIRAL_MESSAGE_CAP = 30;

/** Sparse boost at zero messages (below membership's 1000; above bare affinity). */
export const TOPIC_VIRAL_MAX = 420;

/** Points lost per message exchanged in the topic (sparse term). */
export const TOPIC_VIRAL_PER_MESSAGE = TOPIC_VIRAL_MAX / TOPIC_VIRAL_MESSAGE_CAP;

/** Recent-message window for conversation heat (hours). */
export const TOPIC_CONVO_WINDOW_HOURS = 24;

/** Conversation heat at the recent-message peak. */
export const TOPIC_CONVO_MAX = 360;

/** Recent messages that saturate conversation heat. */
export const TOPIC_CONVO_RECENT_CAP = 20;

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

/**
 * How hard an active conversation is pushed: rises with recent messages, capped.
 * Zero when nobody wrote in the window — sparse term still covers empty rooms.
 */
export function topicConversationBoost(recentMessageCount: unknown): number {
  const n = typeof recentMessageCount === 'number' && Number.isFinite(recentMessageCount)
    ? Math.max(0, Math.floor(recentMessageCount))
    : 0;
  if (n < 1) return 0;
  return Math.min(
    TOPIC_CONVO_MAX,
    Math.round((TOPIC_CONVO_MAX * n) / TOPIC_CONVO_RECENT_CAP),
  );
}

/** Combined viral score used by ranking (sparse + conversation heat). */
export function topicTotalViralBoost(
  messageCount: unknown,
  recentMessageCount: unknown = 0,
): number {
  return topicViralBoost(messageCount) + topicConversationBoost(recentMessageCount);
}

/**
 * True while either boost is meaningful: sparse empty/quiet rooms, or a live
 * conversation in the recent window.
 */
export function topicIsViral(
  messageCount: unknown,
  recentMessageCount: unknown = 0,
): boolean {
  return topicTotalViralBoost(messageCount, recentMessageCount) > 0;
}
