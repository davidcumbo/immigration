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

import type { QueryClient } from '@tanstack/react-query';
import { supabase } from '../supabase';
import { queryKeys, type ViewerId } from '../queryKeys';

/** Whether the viewer accompanies one profile — what every accompany button draws. */
export interface AccompanyStatus {
  following: boolean;
}

const EMPTY_STATUS: AccompanyStatus = { following: false };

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

/**
 * Writes statuses a list already answered into the per-profile entries the buttons read
 * (queryKeys.accompany.status), so no card asks for its own. Only where the entry is missing
 * or older than `fetchStartedAt`, and no follow or unfollow of that profile is in flight
 * (useAccompanyRelationship keys its mutations by the same status key): a tap writes its
 * optimistic value at once, and a list answered before the server took the tap must not undo it.
 */
export function seedAccompanyStatuses(
  queryClient: QueryClient,
  viewerId: ViewerId,
  statuses: Iterable<readonly [userId: string, status: AccompanyStatus]>,
  fetchStartedAt: number,
): void {
  for (const [userId, status] of statuses) {
    const key = queryKeys.accompany.status(viewerId, userId);
    const updatedAt = queryClient.getQueryState(key)?.dataUpdatedAt ?? 0;
    if (updatedAt >= fetchStartedAt || queryClient.isMutating({ mutationKey: key }) > 0) continue;
    queryClient.setQueryData<AccompanyStatus>(key, status);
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
