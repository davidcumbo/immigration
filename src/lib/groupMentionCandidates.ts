/**
 * @mention candidates for a group chat: current members only.
 * Same handle rules as comment mentions. Cached per group for 10 minutes.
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

const cacheByGroup = new Map<string, CacheEntry>();

export function clearGroupMentionCandidateCache(groupId?: string): void {
  if (groupId) cacheByGroup.delete(groupId);
  else cacheByGroup.clear();
}

export async function loadGroupMentionCandidates(
  groupId: string,
  viewerId: string,
): Promise<MentionCandidate[]> {
  if (!groupId || !viewerId) return [];
  const hit = cacheByGroup.get(groupId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.rows;

  const { data, error } = await supabase
    .from('group_members')
    .select(
      'user_id, profile:profiles!group_members_user_id_fkey(username, full_name, avatar_url)',
    )
    .eq('group_id', groupId)
    .order('joined_at', { ascending: true })
    .limit(MENTION_CANDIDATE_FETCH);

  if (error) {
    console.error('Error loading group mention candidates:', error);
    return [];
  }

  const byId = new Map<string, MentionCandidate>();
  for (const row of data || []) {
    const uid = String((row as { user_id?: string }).user_id || '');
    if (!uid || uid === viewerId || byId.has(uid)) continue;
    const profile = (row as {
      profile?: {
        username?: string | null;
        full_name?: string | null;
        avatar_url?: string | null;
      } | null;
    }).profile;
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
  }

  const candidates = uniquifyMentionHandles([...byId.values()]);
  cacheByGroup.set(groupId, { at: Date.now(), rows: candidates });
  return candidates;
}
