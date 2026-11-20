/**
 * @mention candidates for a group topic: people who already posted in that tema
 * (non-anonymous). Not the whole group roster. Cached per group+topic for 10 minutes.
 */

import { supabase } from './supabase';
import {
  MENTION_CANDIDATE_FETCH,
  mentionHandle,
  uniquifyMentionHandles,
  type MentionCandidate,
} from './commentMentions';

const TTL_MS = 10 * 60 * 1000;

type CacheEntry = { at: number; rows: MentionCandidate[] };

const cacheByScope = new Map<string, CacheEntry>();

function scopeKey(groupId: string, topicId: string | null): string {
  return `${groupId}:${topicId || 'general'}`;
}

export function clearGroupMentionCandidateCache(groupId?: string): void {
  if (!groupId) {
    cacheByScope.clear();
    return;
  }
  for (const key of [...cacheByScope.keys()]) {
    if (key.startsWith(`${groupId}:`)) cacheByScope.delete(key);
  }
}

/**
 * @param topicId real topic uuid, or null/`general` for the group's main channel.
 */
export async function loadGroupMentionCandidates(
  groupId: string,
  viewerId: string,
  topicId: string | null = null,
): Promise<MentionCandidate[]> {
  if (!groupId || !viewerId) return [];
  const scopedTopic = topicId && topicId !== 'general' ? topicId : null;
  const key = scopeKey(groupId, scopedTopic);
  const hit = cacheByScope.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.rows;

  // Recent non-anonymous senders in this tema only — then uniquify. PostgREST
  // has no cheap DISTINCT+join here, so a short newest page is enough for @.
  let query = supabase
    .from('messages')
    .select(
      'sender_id, sender:profiles!messages_sender_id_fkey(username, full_name, avatar_url)',
    )
    .eq('group_id', groupId)
    .eq('is_anonymous', false)
    .not('sender_id', 'is', null)
    .order('created_at', { ascending: false, nullsFirst: false })
    .limit(Math.min(400, MENTION_CANDIDATE_FETCH * 5));

  query = scopedTopic
    ? query.eq('topic_id', scopedTopic)
    : query.is('topic_id', null);

  const { data, error } = await query;

  if (error) {
    console.error('Error loading topic mention candidates:', error);
    return [];
  }

  const byId = new Map<string, MentionCandidate>();
  for (const row of data || []) {
    const uid = String((row as { sender_id?: string }).sender_id || '');
    if (!uid || uid === viewerId || byId.has(uid)) continue;
    const profile = (row as {
      sender?: {
        username?: string | null;
        full_name?: string | null;
        avatar_url?: string | null;
      } | null;
    }).sender;
    const handle = mentionHandle({
      id: uid,
      username: profile?.username,
      fullName: profile?.full_name,
    });
    if (!handle) continue;
    byId.set(uid, {
      id: uid,
      username: handle,
      fullName: (profile?.full_name || handle).trim(),
      avatarUrl: profile?.avatar_url || '',
    });
    if (byId.size >= MENTION_CANDIDATE_FETCH) break;
  }

  const candidates = uniquifyMentionHandles([...byId.values()]);
  cacheByScope.set(key, { at: Date.now(), rows: candidates });
  return candidates;
}
