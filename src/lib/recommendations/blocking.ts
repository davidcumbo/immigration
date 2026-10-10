/**
 * Blocking and muting — client wrappers.
 *
 * Unlike the recommendation reads in ./client, these DO surface failures. A block is a
 * safety action: silently failing to apply one would leave someone believing they are
 * protected when they are not, which is worse than an error message.
 *
 * Enforcement is entirely server-side (see 20260906090000_user_blocks.sql). Nothing here
 * filters anything — these functions only record the decision. That matters because it
 * means a compromised or modified client cannot undo a block by not calling us.
 */

import { supabase } from '../supabase';

export type BlockKind = 'block' | 'mute';

export type BlockReason =
  | 'harassment'
  | 'spam'
  | 'inappropriate'
  | 'not_interested'
  | 'other';

export interface BlockedUser {
  id: string;
  kind: BlockKind;
  fullName: string | null;
  username: string | null;
  avatarUrl: string | null;
  createdAt: string;
}

/**
 * Blocks or mutes someone.
 *
 * `block` is symmetric and also stops messaging in both directions; `mute` is one-way and
 * silent. The distinction is enforced in the database, not here.
 */
export async function blockUser(
  userId: string,
  kind: BlockKind = 'block',
  reason?: BlockReason
): Promise<void> {
  const { error } = await supabase.rpc('block_user', {
    p_user_id: userId,
    p_kind: kind,
    p_reason: reason ?? null,
  });
  if (error) throw error;
}

export async function unblockUser(userId: string): Promise<void> {
  const { error } = await supabase.rpc('unblock_user', { p_user_id: userId });
  if (error) throw error;
}

/**
 * Given a batch of author/person ids already fetched from a shared, viewer-agnostic
 * source (a feed page, a story strip), returns the subset blocked with the viewer in
 * either direction — so already-cached content can still be filtered per viewer without
 * folding a viewer-specific decision into the shared cache itself.
 *
 * By default it fails open (returns []) on error: this is a defence-in-depth filter layered
 * on top of server-side exclusion that already applies in most paths, not the sole
 * enforcement — a transient failure here must not take down the feed it filters.
 *
 * `failClosed: true` throws instead, on an error or on any answer that is not an array of
 * ids — for a caller that would otherwise draw content no server-side check has filtered
 * (the Home stories strip drawing a copy held from the last visit). That caller decides
 * what to draw without an answer; "nobody is blocked" is never assumed for it.
 */
export async function fetchBlockedAmong(
  ids: (string | null | undefined)[],
  options: { failClosed?: boolean } = {},
): Promise<Set<string>> {
  const candidates = Array.from(new Set(ids.filter((id): id is string => !!id)));
  if (candidates.length === 0) return new Set();
  let data: unknown;
  try {
    const answer = await supabase.rpc('rec_blocked_among', { p_ids: candidates });
    if (answer.error) throw answer.error;
    data = answer.data;
  } catch (error) {
    if (options.failClosed) throw error;
    return new Set();
  }
  if (!Array.isArray(data)) {
    if (options.failClosed) throw new Error('rec_blocked_among: unexpected answer');
    return new Set();
  }
  if (options.failClosed && !data.every((id) => typeof id === 'string')) {
    throw new Error('rec_blocked_among: unexpected answer');
  }
  return new Set(data as string[]);
}

/** The viewer's own list. Only people THEY acted on — never who blocked them. */
export async function fetchBlockedUsers(): Promise<BlockedUser[]> {
  const { data, error } = await supabase.rpc('my_blocked_users');
  if (error) throw error;
  return Array.isArray(data) ? (data as unknown as BlockedUser[]) : [];
}

/**
 * People search.
 *
 * Routed through an RPC rather than a direct `profiles` query because profiles' own SELECT
 * policy is `USING (true)` — correct for rendering a post's author, wrong for discovery.
 * The RPC applies blocking, banning and deactivation server-side.
 */
export interface ProfileSearchResult {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  current_city: string | null;
  country: string | null;
}

export async function searchProfiles(
  query: string,
  limit = 15
): Promise<ProfileSearchResult[]> {
  const term = query.trim();
  if (term.length < 2) return [];
  try {
    const { data, error } = await supabase.rpc('search_profiles', {
      p_query: term,
      p_limit: limit,
    });
    if (error || !data) return [];
    return Array.isArray(data) ? (data as unknown as ProfileSearchResult[]) : [];
  } catch {
    // Search degrading to "no people found" is acceptable; throwing would take down the
    // other nine result categories on the page with it.
    return [];
  }
}
