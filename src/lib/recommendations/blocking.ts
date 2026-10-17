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

import { partialMatchKey, type QueryClient } from '@tanstack/react-query';
import { supabase } from '../supabase';
import { HOME_PAGE_MAX_AGE_MS } from '../homeAggregatorClient';
import { LAST_CLEARANCE_MAX_AGE_MS } from '../homeStrips';
import { queryKeys, type ViewerId } from '../queryKeys';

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
 * is honoured once any answer names it (knownBlocks below), but a reload within the Worker's
 * ten-second cache starts a page lifetime that knows of no answer, and may be served the page
 * assembled before that block — the story and the Short are drawn until the next page. Storing
 * who blocked the viewer would keep, on the device, a list the server never shows them
 * (fetchBlockedUsers below lists only the viewer's own actions); the window is bounded by that cache.
 */
const NO_SESSION_BLOCKS: ReadonlySet<string> = new Set();
let sessionBlockIds: ReadonlySet<string> = NO_SESSION_BLOCKS;
/** Told of every change to sessionBlocks and to knownBlocks below. */
const sessionBlockListeners = new Set<() => void>();

/** The account whose blocks these are, once its session is adopted: what storage is read and written for. */
let sessionBlocksViewer: string | null = null;
let listeningToOtherTabs = false;

/*
 * ── What this page lifetime knows is blocked with the viewer, and since when ────────────────────
 *
 * Every account a stories block answer NAMED (the strip's own check, or the Home aggregator's seed:
 * components/StoriesCoverflow.tsx, hooks/useHomeFeed.ts) or that this session blocked, with the latest
 * moment that happened. ONE record, in memory, for every surface that draws from an answer given
 * before (the stories strip, its viewer, the Shorts row): it does not live in the query cache, so no
 * key change, no garbage collection and no answer about another author set can lose it, and an
 * answer that names nobody never erases it — it only ever adds, or moves an entry later.
 *
 * An entry stops counting only with time (knownBlockedAt): LAST_CLEARANCE_MAX_AGE_MS after it was
 * last named — and, even then, never against an answer ASKED before it, which cannot know of it
 * (answerAskedAt below: an answer is as old as its question, not as the moment it landed). That is
 * the accepted bound after an unblock, by either side: the author returns once the entry is that old
 * and an answer asked after it (the next first page) says nobody is blocked.
 *
 * It belongs to the adopted account (adoptSessionBlocksViewer) and to no other: a note for any other
 * account — a late answer of the account that signed out — is ignored, and clearSessionBlocks
 * (sign-out, account switch) forgets it with the rest of the session.
 */
export type KnownBlocks = ReadonlyMap<string, number>;
const NO_KNOWN_BLOCKS: KnownBlocks = new Map();
let knownBlockTimes: KnownBlocks = NO_KNOWN_BLOCKS;

/** The record with `ids` named at `at`, or null when that changes nothing. */
function withNamed(ids: Iterable<string>, at: number): KnownBlocks | null {
  let next: Map<string, number> | null = null;
  for (const id of ids) {
    if (typeof id !== 'string' || id.length === 0 || ((next ?? knownBlockTimes).get(id) ?? Number.NEGATIVE_INFINITY) >= at) continue;
    next ??= new Map(knownBlockTimes);
    next.set(id, at);
  }
  return next;
}

function notifyBlockListeners(): void {
  sessionBlockListeners.forEach((listener) => {
    try { listener(); } catch { /* a listener never breaks a block */ }
  });
}

/**
 * A stories block answer for `viewerId` landed at `at`, naming `ids` (it may name nobody: nothing
 * changes then). Only for the adopted account: anyone else's answer is dropped.
 */
export function noteBlocked(viewerId: string, ids: Iterable<string>, at: number): void {
  if (viewerId !== sessionBlocksViewer) return;
  const next = withNamed(ids, at);
  if (next === null) return;
  knownBlockTimes = next;
  notifyBlockListeners();
}

/** The record for `viewerId` (empty for any account but the adopted one). Stable between changes. */
export function knownBlocks(viewerId: string | null | undefined): KnownBlocks {
  return viewerId && viewerId === sessionBlocksViewer ? knownBlockTimes : NO_KNOWN_BLOCKS;
}

/**
 * Who in `known` still counts at `now` for a caller drawing from an answer asked at `since`
 * (Infinity: it draws from none): everyone named in the last LAST_CLEARANCE_MAX_AGE_MS, and everyone
 * named at or after `since`. And when the next of them stops counting (null: none will, before
 * something else changes), so the caller is drawn again then.
 */
export function knownBlockedAt(known: KnownBlocks, since: number, now: number): { blocked: string[]; lapsesAt: number | null } {
  const blocked: string[] = [];
  let lapsesAt: number | null = null;
  for (const [id, namedAt] of known) {
    const until = namedAt + LAST_CLEARANCE_MAX_AGE_MS;
    if (namedAt >= since) blocked.push(id);
    else if (until > now) {
      blocked.push(id);
      lapsesAt = lapsesAt === null ? until : Math.min(lapsesAt, until);
    }
  }
  return { blocked: blocked.sort(), lapsesAt };
}

/*
 * When the question behind an answer held in memory LEFT: the server decided it then, or later, so
 * it cannot know of a block named since — however late it lands. Kept beside the answer itself (the
 * stories strip's block answers, the Shorts row's rows), by identity, by whoever writes it: the
 * request (when it leaves) or the Home aggregator's seed (as old as its page may be).
 */
const askedAtByAnswer = new WeakMap<object, number>();

/** `answer`, dated by when its question left. */
export function datedAnswer<T extends object>(answer: T, askedAt: number): T {
  askedAtByAnswer.set(answer, askedAt);
  return answer;
}

/** When the question behind `answer` left — 0 for an answer of unknown date: it may predate anything named. */
export function answerAskedAt(answer: object): number {
  return askedAtByAnswer.get(answer) ?? 0;
}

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

/** A new set of this session's blocks: what it adds is noted as named now (knownBlocks), one notification for both. */
function publishSessionBlocks(next: ReadonlySet<string>): void {
  const added = [...next].filter((id) => !sessionBlockIds.has(id));
  const known = sessionBlocksViewer !== null ? withNamed(added, Date.now()) : null;
  if (known !== null) knownBlockTimes = known;
  sessionBlockIds = next;
  notifyBlockListeners();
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
 * Another account than the one adopted before starts with nothing known (knownBlocks).
 */
export function adoptSessionBlocksViewer(viewerId: string): void {
  if (viewerId !== sessionBlocksViewer) knownBlockTimes = NO_KNOWN_BLOCKS;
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
 * Sign-out and account switch (lib/AuthContext.tsx): this page lifetime forgets them, and what it knew
 * of blocks (knownBlocks), and nothing is taken up until an account is adopted again — then only that
 * account's. What the device stored is kept for as long as it is stored (expired entries are dropped):
 * the caches that can bring back a page from before a block serve it to the same account if it signs
 * in again within their lifetime.
 */
export function clearSessionBlocks(): void {
  sessionBlocksViewer = null;
  knownBlockTimes = NO_KNOWN_BLOCKS;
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
  // The account it is made for: stored under that account whatever happens meanwhile (it signs in
  // again within the caches' lifetime and takes it up), but if another is adopted by the time the
  // server answers (a sign-out, an account switch), this page lifetime never shows it to that one.
  const viewerId = sessionBlocksViewer;
  const { error } = await supabase.rpc('block_user', {
    p_user_id: userId,
    p_kind: kind,
    p_reason: reason ?? null,
  });
  if (error) throw error;
  if (viewerId !== null) {
    const now = Date.now();
    writeStoredBlocks([
      ...storedBlocksWithout(viewerId, userId, now),
      { viewerId, id: userId, until: now + HOME_PAGE_MAX_AGE_MS },
    ]);
  }
  if (sessionBlocksViewer !== viewerId) return;
  publishSessionBlocks(new Set(sessionBlockIds).add(userId));
}

/** Undoes a block or a mute. What the server answered before still hides the account until it is asked again. */
export async function unblockUser(userId: string): Promise<void> {
  const viewerId = sessionBlocksViewer; // as blockUser: stored for that account, shown only to it
  const { error } = await supabase.rpc('unblock_user', { p_user_id: userId });
  if (error) throw error;
  if (viewerId !== null) {
    writeStoredBlocks(storedBlocksWithout(viewerId, userId, Date.now()));
  }
  if (sessionBlocksViewer !== viewerId) return;
  const next = new Set(sessionBlockIds);
  next.delete(userId);
  publishSessionBlocks(next);
}

/**
 * After the viewer blocks, mutes or unblocks `userId`: every cached ranking (a new exclusion, or
 * one lifted), the Shorts grid (shorts_browse_feed leaves out blocked and muted authors), every
 * accompany list, batch and count (the lists leave out blocked accounts) — and of the per-profile
 * statuses, held for ten minutes (useAccompanyRelationship), only the one with `userId`: a block
 * tears down the accompany edge between the two accounts in either direction (block_user,
 * 20260908090000) and changes no other. So a block made beside the Home rails costs the rails'
 * own refetch, which seeds their cards again, not one status read per card.
 *
 * Invalidated, not refetched by hand: what is mounted refetches once, the rest when it next mounts.
 */
export function invalidateAfterBlockChange(queryClient: QueryClient, viewerId: ViewerId, userId: string): void {
  void queryClient.invalidateQueries({ queryKey: queryKeys.recommendations.all });
  void queryClient.invalidateQueries({ queryKey: queryKeys.feed.shortsGrid(viewerId) });
  void queryClient.invalidateQueries({
    queryKey: queryKeys.accompany.all,
    predicate: (query) => !partialMatchKey(query.queryKey, queryKeys.accompany.statuses),
  });
  void queryClient.invalidateQueries({ queryKey: queryKeys.accompany.status(viewerId, userId) });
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
