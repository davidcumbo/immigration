import { supabase } from './supabase';
import { isMissingRpc } from './rpcFallback';
import { topicCountsFromAggregates, topicCountsFromMessages, type TopicCountAggregate } from './groupTopicCounts';

/** See lib/sessionPulseFetch.ts: do not re-ask for a function known to be absent. */
let rpcMissing = false;

/**
 * Messages per topic for one group — one RPC, or the previous whole-group read when the
 * function is not deployed. Null when neither could be read; the caller keeps what it shows.
 */
export async function fetchTopicMessageCounts(groupId: string): Promise<Record<string, number> | null> {
  if (!rpcMissing) {
    const { data, error } = await supabase.rpc('group_topic_message_counts', { p_group_id: groupId }, { get: true });
    if (!error) return topicCountsFromAggregates((data ?? []) as TopicCountAggregate[]);
    if (!isMissingRpc(error)) return null;
    rpcMissing = true;
  }

  const { data, error } = await supabase.from('messages').select('topic_id').eq('group_id', groupId);
  if (error || !data) return null;
  return topicCountsFromMessages(data);
}
