/**
 * How many messages each topic of a group holds — what orders the "popular" topics tab.
 *
 * The group page used to work this out in the browser: it selected the `topic_id` of EVERY
 * message the group had ever received and counted them in a loop. The cost grew with the
 * age of the group, was paid again by every member on every open, and stopped being correct
 * the moment a group passed the API's row cap — the count silently became "of the first N".
 *
 * `group_topic_message_counts()` does the same count where the rows are and returns one
 * row per topic. The previous read is kept as the fallback for a database the function has
 * not been applied to yet (lib/rpcFallback.ts). Both shapes are reduced here; the reads
 * themselves are in groupTopicCountsClient.ts.
 */

/** 'general' is the page's name for messages that belong to no topic. */
export const GENERAL_TOPIC_KEY = 'general';

export interface TopicCountAggregate {
  topic_id: string | null;
  message_count: number | string | null;
}

/** One row per topic, as the RPC returns them. */
export function topicCountsFromAggregates(rows: TopicCountAggregate[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of rows) {
    const count = Number(row.message_count);
    if (!Number.isFinite(count) || count <= 0) continue;
    const key = row.topic_id || GENERAL_TOPIC_KEY;
    counts[key] = (counts[key] || 0) + count;
  }
  return counts;
}

/** One row per message, as the fallback read returns them. */
export function topicCountsFromMessages(rows: Array<{ topic_id: string | null }>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of rows) {
    const key = row.topic_id || GENERAL_TOPIC_KEY;
    counts[key] = (counts[key] || 0) + 1;
  }
  return counts;
}
