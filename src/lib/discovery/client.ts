/**
 * The one read behind the discovery mix.
 *
 * `rec_discovery_profile` answers everything durable in a single call: the accounts this
 * reader follows, how many people and groups that is, what they already did today, and the
 * engine's 7-day record of how they treat suggestions. It replaces the two per-surface count
 * queries the people and community rails each used to make, so the mix costs fewer requests
 * than the cadence it supersedes — which is the standing rule for anything on the feed's path.
 *
 * DEPLOY ORDER. Additive, in two parts (the migration and this call), each with its own
 * approval: while the function is not deployed, `isMissingRpc` selects the fallback below and
 * the mix runs on the same numbers the old policies used. Only "the function does not exist"
 * takes that path — a timeout must never turn one request into three (src/lib/rpcFallback.ts).
 *
 * A FAILED READ IS UNKNOWN, NOT ZERO. Every number stays null, `resolved` stays false, and the
 * budget falls back to its neutral baseline. Reading a network error as "follows nobody" would
 * push the cadence to its maximum for exactly the readers whose connection is already poor.
 */

import { supabase } from '../supabase';
import { isMissingRpc } from '../rpcFallback';
import { suggestionDay } from '../suggestionDay';
import { UNKNOWN_DISCOVERY_PROFILE, type DiscoveryProfile } from './types';

/** Caps mirrored from the migration: the server sends no more than this, whatever it holds. */
export const FOLLOWED_USERS_CAP = 500;
export const FOLLOWED_BUSINESSES_CAP = 200;
export const COMMUNITIES_CAP = 100;

function count(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
}

function ids(value: unknown, cap: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string' || entry.length === 0 || entry.length > 64) continue;
    out.push(entry);
    if (out.length >= cap) break;
  }
  return out;
}

export function parseDiscoveryProfile(data: unknown): DiscoveryProfile {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return UNKNOWN_DISCOVERY_PROFILE;
  const row = data as Record<string, unknown>;
  const accompanying = count(row.accompanying);
  const followed = ids(row.followed_user_ids, FOLLOWED_USERS_CAP);
  const businesses = ids(row.followed_business_ids, FOLLOWED_BUSINESSES_CAP);
  return {
    accompanying,
    communities: count(row.communities),
    addedToday: count(row.added_today),
    joinedToday: count(row.joined_today),
    positives: count(row.positives),
    negatives: count(row.negatives),
    exposures: count(row.exposures),
    followedUserIds: followed,
    followedBusinessIds: businesses,
    // The server sends the newest 500 people and 200 pages. A reader past either cap cannot be
    // classified from these lists — an older friend or page would read as a stranger and be
    // labelled "Sugerido para ti" — so the mix stands down rather than guess. There is no page
    // COUNT in the payload, so a list that comes back AT its cap is taken to be cut short.
    followedComplete: accompanying !== null && accompanying <= followed.length
      && businesses.length < FOLLOWED_BUSINESSES_CAP,
    resolved: true,
  };
}

/**
 * The pre-RPC shape of the same answer, from the reads the rails already made.
 *
 * Three table reads under the reader's own row-level security — their follow edges, their
 * memberships, the pages they follow. The engine's 7-day window is NOT available this way
 * (those tables are reachable only through its own functions, by design), so the learning
 * terms stay unknown and the budget simply does not apply them.
 */
async function fallbackProfile(viewerId: string, day: { start: string; end: string }): Promise<DiscoveryProfile> {
  const [follows, groups, pages] = await Promise.all([
    supabase.from('user_follows').select('followed_id, created_at')
      .eq('follower_id', viewerId).order('created_at', { ascending: false }).limit(FOLLOWED_USERS_CAP),
    supabase.from('group_members').select('group_id, joined_at')
      .eq('user_id', viewerId).limit(COMMUNITIES_CAP),
    supabase.from('business_followers').select('business_id')
      .eq('user_id', viewerId).limit(FOLLOWED_BUSINESSES_CAP),
  ]);
  if (follows.error || groups.error) return UNKNOWN_DISCOVERY_PROFILE;

  const followRows = follows.data ?? [];
  const groupRows = groups.data ?? [];
  const inDay = (at: string | null | undefined) => Boolean(at && at >= day.start && at < day.end);
  return {
    accompanying: followRows.length,
    communities: groupRows.length,
    addedToday: followRows.filter((row) => inDay(row.created_at)).length,
    joinedToday: groupRows.filter((row) => inDay(row.joined_at)).length,
    positives: null,
    negatives: null,
    exposures: null,
    followedUserIds: followRows.map((row) => row.followed_id).filter(Boolean),
    followedBusinessIds: pages.error ? [] : (pages.data ?? []).map((row) => row.business_id).filter(Boolean),
    // These reads asked for at most the caps, so a reader at either cap may follow more.
    followedComplete: followRows.length < FOLLOWED_USERS_CAP
      && (pages.error ? false : (pages.data ?? []).length < FOLLOWED_BUSINESSES_CAP),
    resolved: true,
  };
}

export async function fetchDiscoveryProfile(
  viewerId: string,
  now = Date.now(),
): Promise<DiscoveryProfile> {
  const day = suggestionDay(now);
  try {
    // `as any`: database.types.ts is generated from the live schema, so this function is not
    // in it until its migration is applied (the same way paths_contextual_for_short shipped).
    const { data, error } = await supabase.rpc('rec_discovery_profile' as any, {
      p_day_start: day.start,
      p_day_end: day.end,
    } as any);
    if (!error) return parseDiscoveryProfile(data);
    if (!isMissingRpc(error)) return UNKNOWN_DISCOVERY_PROFILE;
  } catch {
    return UNKNOWN_DISCOVERY_PROFILE;
  }
  try {
    return await fallbackProfile(viewerId, day);
  } catch {
    return UNKNOWN_DISCOVERY_PROFILE;
  }
}
