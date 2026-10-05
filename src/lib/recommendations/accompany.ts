/**
 * "Acompanhar" — person-to-person accompany relationships. Client wrappers.
 *
 * Same discipline as ./blocking: writes (follow/unfollow) THROW on failure — the caller is
 * driving an optimistic UI update that must know to roll back. Reads degrade to an empty/
 * false shape instead of throwing, the same way every recommendation read in ./client does,
 * because a relationship button failing to load its own state is a visual nuisance, not a
 * safety problem the way a failed block would be.
 *
 * Enforcement is entirely server-side (see the accompany-system migrations): self-follow,
 * blocked pairs, banned/deactivated targets and rate limits are all rejected inside
 * follow_user, never here. This module only records the decision and asks for state back.
 */

import { supabase } from '../supabase';

export interface AccompanyStatus {
  following: boolean;
  followedBy: boolean;
}

const EMPTY_STATUS: AccompanyStatus = { following: false, followedBy: false };

export interface Companion {
  id: string;
  fullName: string | null;
  username: string | null;
  avatarUrl: string | null;
  profession: string | null;
  createdAt: string;
  /** Whether the VIEWER (not the profile being looked at) accompanies this row. */
  accompanying: boolean;
}

export async function followUser(userId: string): Promise<void> {
  const { error } = await supabase.rpc('follow_user', { p_user_id: userId });
  if (error) throw error;
}

export async function unfollowUser(userId: string): Promise<void> {
  const { error } = await supabase.rpc('unfollow_user', { p_user_id: userId });
  if (error) throw error;
}

export async function fetchAccompanyStatus(userId: string): Promise<AccompanyStatus> {
  try {
    const { data, error } = await supabase.rpc('rec_accompany_status', { p_user_id: userId });
    if (error || !data) return EMPTY_STATUS;
    return data as unknown as AccompanyStatus;
  } catch {
    return EMPTY_STATUS;
  }
}

/**
 * Batch resolution for cards/lists (§12) — one round trip for every profile id currently
 * rendered, instead of one RPC per card. Keys are profile ids as strings.
 */
export async function fetchAccompanyStatusBatch(
  userIds: string[]
): Promise<Record<string, AccompanyStatus>> {
  const ids = Array.from(new Set(userIds.filter(Boolean)));
  if (ids.length === 0) return {};
  try {
    const { data, error } = await supabase.rpc('rec_accompany_status_batch', {
      p_user_ids: ids,
    });
    if (error || !data) return {};
    return data as unknown as Record<string, AccompanyStatus>;
  } catch {
    return {};
  }
}

/** Companheiros: who accompanies this profile. */
export async function fetchCompanions(
  userId: string,
  limit = 40,
  offset = 0
): Promise<Companion[]> {
  try {
    const { data, error } = await supabase.rpc('list_companions', {
      p_user_id: userId,
      p_limit: limit,
      p_offset: offset,
    });
    if (error || !data) return [];
    return Array.isArray(data) ? (data as unknown as Companion[]) : [];
  } catch {
    return [];
  }
}

/** Acompanhando: who this profile accompanies. */
export async function fetchAccompanying(
  userId: string,
  limit = 40,
  offset = 0
): Promise<Companion[]> {
  try {
    const { data, error } = await supabase.rpc('list_accompanying', {
      p_user_id: userId,
      p_limit: limit,
      p_offset: offset,
    });
    if (error || !data) return [];
    return Array.isArray(data) ? (data as unknown as Companion[]) : [];
  } catch {
    return [];
  }
}

/** Active relationships added by this viewer during their local calendar day.
 * Existing SELECT RLS restricts this read to the authenticated viewer's edges.
 * Keep failures unresolved so a network error cannot trigger the highest cadence.
 */
export async function fetchDailyAccompanyCount(viewerId: string, start: string, end: string): Promise<number> {
  const { count, error } = await supabase.from('user_follows')
    .select('followed_id', { count: 'exact', head: true })
    .eq('follower_id', viewerId).gte('created_at', start).lt('created_at', end);
  if (error) throw error;
  if (count == null) throw new Error('Daily accompany count unavailable');
  return count;
}
