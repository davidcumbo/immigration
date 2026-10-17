/**
 * Blocking and muting — client wrappers.
 *
 * Unlike the recommendation reads in ./client, these DO surface failures. A block is a
 * safety action: silently failing to apply one would leave someone believing they are
 * protected when they are not, which is worse than an error message.
 *
 * Enforcement is entirely server-side (see 20260906090000_user_blocks.sql). These functions
 * record the decision; what this page lifetime remembers of it (sessionBlocks below) only ever
 * hides more on this device, never less. That matters because it means a compromised or
 * modified client cannot undo a block by not calling us.
 */

import { supabase } from '../supabase';
import { HOME_PAGE_MAX_AGE_MS } from '../homeAggregatorClient';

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

/*
 * ── What this session knows the viewer blocked or muted ─────────────────────────────────────
 *
 * A block or a mute is honoured on this device at once, by every surface that draws what the
 * server answered for this viewer before it (the Home stories strip, its lightbox, the Shorts
 * row): an answer held in memory, a page the Home aggregator assembled before it, or one of the
 * caches in between — the Worker keeps a viewer's page for ten seconds, the browser for as long
 * (worker/feed/api.ts), so a refresh right after a block can bring the old page back. Nothing
 * here can tell a fresh answer from a cached one, so an account stays in this set until the
 * viewer undoes it (unblockUser, from any screen) or the session ends: it only ever hides more.
 *
 * Those caches outlive the page: a reload (a pull-down on a phone, a relaunched app) or a second
 * tab gets the same cached page, in a page lifetime that remembers nothing. So each block is also
 * written to this device's storage for as long as a page from before it can still arrive
 * (HOME_PAGE_MAX_AGE_MS), under the account that made it, read back when that account's session
 * is adopted (adoptSessionBlocksViewer, from lib/AuthContext.tsx) and taken up by every other tab
 * at once. Only the viewer's own actions — never who blocked them.
 *
 * It belongs to the signed-in account: AuthContext clears it with the rest of the account's state on
 * sign-out and on an account switch (clearSessionBlocks), and another account never takes it up.
 * The stored entries stay until they expire, for that account alone: signed in again within the
 * caches' lifetime, it may be served the same page from before the block.
 *
 * Accepted, deliberately: a block made BY the other person is not stored. Within a page lifetime it
 * is honoured once any answer names it (lib/homeStrips.ts knownStoryBlocks), but a reload within the
 * Worker's ten-second cache starts a page lifetime that knows of no answer, and may be served the
 * page assembled before that block — the story and the Short are drawn until the next page. Storing
 * who blocked the viewer would keep, on the device, a list the server never shows them
 * (fetchBlockedUsers below lists only the viewer's own actions); the window is bounded by that cache.
 */
const NO_SESSION_BLOCKS: ReadonlySet<string> = new Set();
let sessionBlockIds: ReadonlySet<string> = NO_SESSION_BLOCKS;
const sessionBlockListeners = new Set<() => void>();
/** The account whose blocks these are, once its session is adopted: what storage is read and written for. */
let sessionBlocksViewer: string | null = null;
let listeningToOtherTabs = false;

const STORAGE_KEY = 'himmih.session.blocks';
interface StoredBlock { viewerId: string; id: string; until: number }

function isStoredBlock(value: unknown): value is StoredBlock {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  return typeof entry.viewerId === 'string' && typeof entry.id === 'string' && typeof entry.until === 'number';
}

/** The blocks, of every account, in a stored value that a page from before them can still bring back. */
function parseStoredBlocks(value: string | null, now: number): StoredBlock[] {
  try {
    const parsed: unknown = JSON.parse(value ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isStoredBlock).filter((entry) => entry.until > now) : [];
  } catch {
    return [];
  }
}

/** The stored blocks, of every account, that a page from before them can still bring back. */
function readStoredBlocks(now: number): StoredBlock[] {
  try {
    return parseStoredBlocks(globalThis.localStorage?.getItem(STORAGE_KEY) ?? null, now);
  } catch {
    return [];
  }
}

/** The stored blocks without `viewerId`'s of `userId`. */
function storedBlocksWithout(viewerId: string, userId: string, now: number): StoredBlock[] {
  return readStoredBlocks(now).filter((entry) => entry.viewerId !== viewerId || entry.id !== userId);
}

function writeStoredBlocks(entries: StoredBlock[]): void {
  try {
    if (entries.length > 0) globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(entries));
    else globalThis.localStorage?.removeItem(STORAGE_KEY);
  } catch { /* best effort: this page lifetime still hides them */ }
}

function publishSessionBlocks(next: ReadonlySet<string>): void {
  sessionBlockIds = next;
  sessionBlockListeners.forEach((listener) => {
    try { listener(); } catch { /* a listener never breaks a block */ }
  });
}

/**
 * Takes up what this viewer blocked in another page lifetime or tab, as long as it is stored — and,
 * given the value another tab replaced (`previous`), lets go of what that tab unblocked: an entry
 * that had not expired and is gone now. Nothing else removes a stored entry before it expires
 * (a block replaces its own, a sign-out keeps them), so this is the viewer's unblock, from any tab.
 * An entry that merely expired is not let go of: this page lifetime keeps hiding its own blocks.
 */
function takeUpStoredBlocks(previous: string | null = null): void {
  const viewerId = sessionBlocksViewer;
  if (viewerId === null) return;
  const now = Date.now();
  const ofViewer = (entries: StoredBlock[]) => entries.filter((entry) => entry.viewerId === viewerId).map((entry) => entry.id);
  const stored = new Set(ofViewer(readStoredBlocks(now)));
  const unblocked = ofViewer(parseStoredBlocks(previous, now)).filter((id) => !stored.has(id) && sessionBlockIds.has(id));
  if (unblocked.length === 0 && [...stored].every((id) => sessionBlockIds.has(id))) return;
  const next = new Set([...sessionBlockIds, ...stored]);
  unblocked.forEach((id) => next.delete(id));
  publishSessionBlocks(next);
}

/**
 * The signed-in account (lib/AuthContext.tsx, whenever it adopts a session): from now on its
 * blocks are stored, what it stored before is taken up, and so is whatever another tab stores.
 */
export function adoptSessionBlocksViewer(viewerId: string): void {
  sessionBlocksViewer = viewerId;
  if (!listeningToOtherTabs && typeof window !== 'undefined') {
    listeningToOtherTabs = true;
    window.addEventListener('storage', (event) => {
      if (event.key === STORAGE_KEY) takeUpStoredBlocks(event.oldValue);
    });
  }
  takeUpStoredBlocks();
}

/** Accounts blocked or muted on this device in this session. Stable between changes. */
export function sessionBlocks(): ReadonlySet<string> {
  return sessionBlockIds;
}

export function subscribeSessionBlocks(listener: () => void): () => void {
  sessionBlockListeners.add(listener);
  return () => { sessionBlockListeners.delete(listener); };
}

/**
 * Sign-out and account switch (lib/AuthContext.tsx): this page lifetime forgets them, and nothing is
 * taken up until an account is adopted again — then only that account's. What the device stored is
 * kept for as long as it is stored (expired entries are dropped): the caches that can bring back a
 * page from before a block serve it to the same account if it signs in again within their lifetime.
 */
export function clearSessionBlocks(): void {
  sessionBlocksViewer = null;
  writeStoredBlocks(readStoredBlocks(Date.now()));
  publishSessionBlocks(NO_SESSION_BLOCKS);
}

/** A server's block answer, with what this session blocked or muted since it was given. */
export function withSessionBlocks(answered: ReadonlySet<string>, session: ReadonlySet<string>): ReadonlySet<string> {
  if (session.size === 0) return answered;
  if (answered.size === 0) return session;
  return new Set([...answered, ...session]);
}

/**
 * Blocks or mutes someone.
 *
 * `block` is symmetric and also stops messaging in both directions; `mute` is one-way and
 * silent. The distinction is enforced in the database, not here. Once it is recorded, this
 * session hides the account at once (sessionBlocks above).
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
  if (sessionBlocksViewer !== null) {
    const now = Date.now();
    writeStoredBlocks([
      ...storedBlocksWithout(sessionBlocksViewer, userId, now),
      { viewerId: sessionBlocksViewer, id: userId, until: now + HOME_PAGE_MAX_AGE_MS },
    ]);
  }
  publishSessionBlocks(new Set(sessionBlockIds).add(userId));
}

/** Undoes a block or a mute. What the server answered before still hides the account until it is asked again. */
export async function unblockUser(userId: string): Promise<void> {
  const { error } = await supabase.rpc('unblock_user', { p_user_id: userId });
  if (error) throw error;
  if (sessionBlocksViewer !== null) {
    writeStoredBlocks(storedBlocksWithout(sessionBlocksViewer, userId, Date.now()));
  }
  const next = new Set(sessionBlockIds);
  next.delete(userId);
  publishSessionBlocks(next);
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
 * what to draw without an answer; "nobody is blocked" is never assumed for it. Nor for an id
 * that cannot be asked about (null, empty): the content behind it would be drawn unchecked,
 * so that throws too, before anything is asked.
 */
export async function fetchBlockedAmong(
  ids: (string | null | undefined)[],
  options: { failClosed?: boolean } = {},
): Promise<Set<string>> {
  if (options.failClosed && !ids.every((id) => typeof id === 'string' && id.length > 0)) {
    throw new Error('rec_blocked_among: an id that cannot be checked');
  }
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
