/**
 * "Acompanhar" — person-to-person accompany relationships. Client wrappers.
 *
 * Same discipline as ./blocking: writes (follow/unfollow) THROW on failure — the caller is
 * driving an optimistic UI update that must know to roll back. So does the one status read: its
 * answer is held for ten minutes (useAccompanyRelationship), and a failure read as "not
 * accompanying" would be held as if the server had said so; the button keeps its own fallback
 * while it has no answer. The batch and list reads degrade to an empty shape instead, the same
 * way every recommendation read in ./client does: an empty batch seeds nothing (each row then
 * asks for itself) and an empty list draws no row.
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

/** Throws on an error or an answer without `following`: a wrong state must never be cached as the server's. */
export async function fetchAccompanyStatus(userId: string): Promise<AccompanyStatus> {
  const { data, error } = await supabase.rpc('rec_accompany_status', { p_user_id: userId });
  if (error) throw error;
  if (typeof data !== 'object' || data === null || !('following' in data) || typeof data.following !== 'boolean') {
    throw new Error('rec_accompany_status: an answer without `following`');
  }
  return { following: data.following };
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
 * or older than `fetchStartedAt`, no follow or unfollow of that profile is in flight
 * (useAccompanyRelationship keys its mutations by the same status key), and the entry is not
 * waiting to be read back: a tap writes its optimistic value at once, and a list answered before
 * the server took the tap must not undo it.
 *
 * "Waiting to be read back" is an invalidated entry. A follow or unfollow that settles
 * invalidates its status (useAccompanyRelationship's settle), and with no button mounted nothing
 * reads it back — so a list asked before it settled, answered from before the server took it,
 * would otherwise write the old state over it, fresh for ten minutes. A block invalidates the
 * status between the two accounts the same way (blocking.ts invalidateAfterBlockChange). The
 * entry keeps its value and is read by the next button that mounts.
 */
export function seedAccompanyStatuses(
  queryClient: QueryClient,
  viewerId: ViewerId,
  statuses: Iterable<readonly [userId: string, status: AccompanyStatus]>,
  fetchStartedAt: number,
): void {
  for (const [userId, status] of statuses) {
    const key = queryKeys.accompany.status(viewerId, userId);
    const entry = queryClient.getQueryState(key);
    if (entry && (entry.dataUpdatedAt >= fetchStartedAt || entry.isInvalidated)) continue;
    if (queryClient.isMutating({ mutationKey: key }) > 0) continue;
    queryClient.setQueryData<AccompanyStatus>(key, status);
  }
}

/** Page size for Companheiros / Acompanhando sheets (matches RPC default; server caps at 100). */
export const COMPANIONS_PAGE_SIZE = 40;

/** Companheiros: who accompanies this profile. */
export async function fetchCompanions(
  userId: string,
  limit = COMPANIONS_PAGE_SIZE,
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
  limit = COMPANIONS_PAGE_SIZE,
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

/** Mutuals: companions who the viewer also accompanies (`list_companions` flag). */
export function mutualCompanions(rows: Companion[]): Companion[] {
  return rows.filter((row) => row.accompanying);
}

/**
 * Union of Companheiros + Acompanhando for the share "Send to" picker, deduped by id.
 * Mutuals first (companions the viewer also accompanies), then everyone else.
 */
export function mergeShareRecipients(
  companions: Companion[],
  accompanying: Companion[],
): Companion[] {
  const byId = new Map<string, Companion>();
  const mutualIds = new Set(mutualCompanions(companions).map((row) => row.id));
  for (const row of companions) {
    if (row?.id) byId.set(row.id, row);
  }
  for (const row of accompanying) {
    if (!row?.id) continue;
    const prev = byId.get(row.id);
    byId.set(row.id, prev ? { ...prev, accompanying: true } : { ...row, accompanying: true });
  }
  const all = [...byId.values()];
  return [
    ...all.filter((row) => mutualIds.has(row.id)),
    ...all.filter((row) => !mutualIds.has(row.id)),
  ];
}

/** Local filter for the share picker search field. */
export function filterShareRecipients(rows: Companion[], query: string): Companion[] {
  const q = query.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((row) => {
    const name = (row.fullName || '').toLowerCase();
    const user = (row.username || '').toLowerCase();
    return name.includes(q) || user.includes(q);
  });
}
