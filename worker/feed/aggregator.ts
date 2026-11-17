/**
 * The Home aggregator: one request assembles one Home page from the leaves.
 *
 *   browser ── GET /api/home/page?cursor= ──▶ aggregator
 *                                              │ in parallel: ranker settings, the viewer's
 *                                              │ vector, the three pools, the shared page
 *                                              │ (stories/journeys/events/help — KV), and on a
 *                                              │ new session the viewer's following list (Redis)
 *                                              ├─ rank the candidates for THIS viewer, in memory
 *                                              │  (page 0 freezes the order into a session the
 *                                              │  reader then pages through)
 *                                              ├─ hydrate the page's cards by id (colo → KV → one RPC)
 *                                              ├─ the viewer's likes/saves/blocks for those cards
 *                                              │  AND the cards' live counters
 *                                              │  (ONE database call — the only one on a warm open)
 *                                              ├─ order the stories and pick the viral Shorts for
 *                                              │  this viewer, mint their playback tokens
 *                                              └─ blend → one JSON payload the Feed draws from
 *
 * WHAT IT REPLACES. A Home open today is 7–8 browser→database requests: the shared page,
 * the overlay WITH a database ranking (rec_recommend, 74 ms), the stories strip, the stories
 * ranking (rec_surface_stories, 400 candidates × 3 counts), the stories block check, the viral
 * Shorts (shorts_viral_feed) and a token mint. With warm caches this is ONE database call per
 * page (the overlay), and every scroll page is one more. Nothing here is work proportional to
 * the number of viewers except that one bounded call.
 *
 * COUNTERS TRAVEL SEPARATELY. A hydrated card is cached for hours; its like/comment/repost
 * counters are not — they come back with the overlay call (feed_page_overlay) and are laid over
 * the card. Nobody invalidates a card because someone liked it.
 *
 * JOURNEY CARDS RIDE THE SAME CALL. A page with journeys asks the three-argument
 * feed_page_overlay (20261009271000): the same answer plus the viewer's stamps/reposts/saves on
 * those journeys and their live counters. Each journey card used to read its own state from the
 * browser — three requests per card — and now reads none (src/lib/journeyViewerState.ts).
 *
 * THE VIEWER'S OWN STRUCTURES (Redis, FEED_FOLLOWING_LIST "on"). The following list — posts by
 * accounts the viewer follows, placed there ON WRITE by worker/events/fanout.ts — adds what the
 * shared pool may have aged out of; the seen set demotes what this viewer was already shown.
 * Both are read fail-open and only on a new session; markSeen runs after the response.
 *
 * WHAT STAYS AUTHORITATIVE IN POSTGRES. Everything: what is approved, who liked what, who
 * blocked whom, the viewer's preferences. The caches hold copies with short, declared
 * lifetimes (worker/cache/ttl.ts) and the rankings are recomputed from them; a wrong cache
 * entry can only ever mis-order or briefly show a stale counter, never grant access.
 */

import { cacheGet, cacheSet } from '../cache/cache';
import { loadFeedPage, type FeedPagePayload } from '../cache/feed';
import { cacheKeys } from '../cache/keys';
import { coloGet, coloPut } from './edgeCache';
import { loadPlaybackFacts, type PlaybackFact } from '../cache/playback';
import { followingList, markSeen, seenAmong } from '../cache/redisStructures';
import { inRollout, parseRolloutPercent } from '../platform/rollout';
import { callUserRpc } from '../supabaseRpc';
import { mintPlaybackToken, SHORTS_HARD_LIMITS } from '../shorts';
import {
  coldViewerVector, hydratePosts, LeafUnavailable, loadPostPool, loadRankerSettings, loadSession, loadShortPool, loadStoryPool, loadViewerVector,
  storeSession, type FeedCard, type FeedSession, type LeavesEnv,
} from './leaves';
import {
  decodeCursor, encodeCursor, rankPosts, rankStories, rankViralShorts, selectPostCandidates,
  type HomeCursor, type PoolPost, type PoolStory, type RankedItem, type RankedShort,
} from './ranker';

/** Capacity-100k: first page and infinite scroll use 10 posts (never OFFSET). */
export const HOME_PAGE_SIZE = 10;
export const HOME_STORIES_LIMIT = 12;
export const HOME_SHORTS_LIMIT = 6;
/**
 * Ranked ids kept in the Home session. Capped well below the shared pool size so page-0
 * under multi-k concurrent isolations does not materialise 20k reason maps (Worker OOM).
 * ~200 pages of HOME_PAGE_SIZE=10 — enough for real browsing; re-rank on a new session.
 */
export const HOME_SESSION_MAX_IDS = 2_000;
/**
 * Busy-path (lite) session: smaller ranked list so saturated isolates can serve 2xx without
 * re-running per-viewer overlay/vector RPCs. Scroll still works for ~20 pages.
 */
export const HOME_LITE_SESSION_MAX_IDS = 200;
/**
 * Fixed session id for the cold shared shell. Cursor `s` uses this so lite scroll reads the
 * isolate memo — no per-viewer KV session write under multi-k unique-token soaks.
 */
export const HOME_LITE_SESSION_ID = '00000000-0000-4000-8000-000000000001';
/** Isolate-memo TTL for a fresh shared lite shell (cold rank + page-0 cards). */
const HOME_LITE_SHELL_TTL_MS = 30_000;
/**
 * After the fresh TTL, keep serving the last shell while one rebuild runs. A hard expiry
 * made every isolate rebuild at once and the 50k step waited on that build (p50 > 1s).
 */
const HOME_LITE_SHELL_STALE_MS = 5 * 60_000;
/** How many posts from the viewer's own following list may join the candidates on a new session. */
export const FOLLOWING_MERGE_MAX = 50;

export type AggregatorEnv = LeavesEnv & {
  SIGNING_SECRET: string;
  FEED_FOLLOWING_LIST?: string;
  /** 0–100 share while FEED_FOLLOWING_LIST is "on" (default 100). Typo → 0. */
  FEED_FOLLOWING_LIST_PERCENT?: string;
};

/**
 * FEED_FOLLOWING_LIST "on": the viewer's Redis structures (following list, seen set) take part
 * for the rollout share. Fail-open: Redis down → empty list / assume unseen; page never worse
 * than shared pools alone. Percent rollout so capacity-100k can soak without flipping everyone.
 */
export function followingListEnabled(
  env: Pick<AggregatorEnv, 'FEED_FOLLOWING_LIST' | 'FEED_FOLLOWING_LIST_PERCENT'>,
  userId: string,
): boolean {
  if ((env.FEED_FOLLOWING_LIST ?? 'off').trim().toLowerCase() !== 'on') return false;
  return inRollout(
    'feed-following-list',
    userId,
    parseRolloutPercent(env.FEED_FOLLOWING_LIST_PERCENT, 100),
  );
}

/** The viewer's own state on the page's journey cards. */
export interface HomeJourneyOverlay {
  stamped: string[];
  reposted: string[];
  saved: string[];
}

export interface HomeOverlay {
  stamped: string[];
  reposted: string[];
  saved: string[];
  blocked: string[];
  /** The page's post ids in rank order — the client applies it within the page's slots. */
  order: string[];
  /** The strip's story ids in rank order. */
  story_order: string[];
  /**
   * The viewer's state on the page's journey cards (feed_page_overlay with p_journey_ids,
   * 20261009271000). ABSENT when the database did not answer it — the overload not deployed yet,
   * or an answer not in a shape to trust: the client then asks journey_viewer_state itself, once
   * for the page. It decides no visibility, so its absence never refuses the page.
   */
  journeys?: HomeJourneyOverlay;
}

export interface HomePagePayload {
  cursor: string | null;
  page: FeedPagePayload;
  overlay: HomeOverlay;
  /** The strip, already in this viewer's order and without blocked authors. */
  stories: PoolStory[];
  shorts: { rows: RankedShort[]; tokens: Record<string, { exp: number; sig: string }>; ttl: number };
  /** Why each post is here (the ranker's reason codes), for the client's labels. */
  reasons: Record<string, string>;
  personalized: boolean;
  generatedAt: string;
}

export interface AssembleInput {
  env: AggregatorEnv;
  token: string;
  userId: string;
  cursor: string | null;
  /** Shorts already shown this session (the client's dedup list), bounded. */
  excludeShorts: readonly string[];
  /** Work to finish after the response is sent (ctx.waitUntil). Without it, best effort inline. */
  waitUntil?: (promise: Promise<unknown>) => void;
  now?: () => number;
  newId?: () => string;
  /**
   * Lite only: refuse to build a new shell — serve from the isolate memo or throw.
   * Used when both assemble slots are saturated but a warm shell already exists.
   */
  warmOnly?: boolean;
}

const EMPTY_PAGE: FeedPagePayload = { posts: [], turismo: [], journeys: [], events: [], help: [] };

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

interface PostCounts { likes_count: number; comments_count: number; reposts_count: number }
type OverlayLists = Omit<HomeOverlay, 'order' | 'story_order' | 'journeys'>;
/** The journey part of the overlay answer, with the journeys' live counters. */
type JourneyAnswer = HomeJourneyOverlay & { counts: Map<string, PostCounts> };

/**
 * feed_page_overlay, feed_viewer_overlay and rec_blocked_among all read the first 500 author
 * ids and drop the rest without a word. A page never carries that many accounts (≈140 at most),
 * so more means something is wrong — and a block check over part of the list is no check.
 */
export const OVERLAY_AUTHORS_MAX = 500;
/**
 * journey_viewer_state refuses more than 200 ids (it never cuts a list). A shared page carries
 * five journeys; past this the journeys are simply not asked about here and the client asks.
 */
export const OVERLAY_JOURNEYS_MAX = 200;

/** How long this isolate skips the three-argument overload after PostgREST said it is missing. */
export const JOURNEY_OVERLOAD_RECHECK_MS = 5 * 60_000;
let journeyOverloadMissingUntil = 0;

/** Test-only: forget a remembered 404 of the three-argument overload. */
export function resetJourneyOverloadForTests(): void {
  journeyOverloadMissingUntil = 0;
}

/**
 * Shared cold-ranked Home shell for the busy path. Built once per isolate TTL so dozens of
 * concurrent HOME_BUSY fallbacks do not each re-rank the pool or re-hydrate page 0.
 */
interface HomeLiteShell {
  at: number;
  ranked: RankedItem[];
  page0Posts: FeedCard[];
  stories: PoolStory[];
  shorts: RankedShort[];
  shared: FeedPagePayload;
  /** Pre-serialized page-0 JSON + etag — soak hot path avoids per-request stringify. */
  page0Json: string;
  page0Etag: string;
  /** Cards for the first lite pages, so a scroll does not hydrate again. */
  postsById: Record<string, FeedCard>;
}
let homeLiteShell: HomeLiteShell | null = null;
let homeLiteShellBuild: Promise<HomeLiteShell> | null = null;

/** Test-only: drop the shared lite shell so the next call rebuilds. */
export function clearHomeLiteShellForTests(): void {
  homeLiteShell = null;
  homeLiteShellBuild = null;
}

function shellAgeMs(nowMs: number): number | null {
  if (!homeLiteShell) return null;
  return nowMs - homeLiteShell.at;
}

function shellIsFresh(nowMs: number): boolean {
  const age = shellAgeMs(nowMs);
  return age !== null && age < HOME_LITE_SHELL_TTL_MS;
}

/** Fresh, or still inside the stale window where the last shell may be served. */
function shellIsUsable(nowMs: number): boolean {
  const age = shellAgeMs(nowMs);
  return age !== null && age < HOME_LITE_SHELL_STALE_MS;
}

/** True when this isolate can serve the shared lite shell without building one. */
export function hasWarmHomeLiteShell(nowMs: number = Date.now()): boolean {
  return shellIsUsable(nowMs);
}

/**
 * Page-0 body ready to return without assemble/stringify. `stale` means the fresh TTL
 * has passed and the caller should kick one background rebuild. Null when the shell is
 * missing or older than the stale window.
 */
export function peekLitePage0Response(nowMs: number = Date.now()): { json: string; etag: string; stale: boolean } | null {
  if (!homeLiteShell || !shellIsUsable(nowMs)) return null;
  return { json: homeLiteShell.page0Json, etag: homeLiteShell.page0Etag, stale: !shellIsFresh(nowMs) };
}

function startHomeLiteShellBuild(env: AggregatorEnv, token: string, nowMs: number): Promise<HomeLiteShell> {
  if (!homeLiteShellBuild) {
    homeLiteShellBuild = buildHomeLiteShell(env, token, nowMs)
      .then((shell) => {
        publishHomeLiteShell(env, shell);
        return shell;
      })
      .finally(() => { homeLiteShellBuild = null; });
  }
  return homeLiteShellBuild;
}

/** One background rebuild when the shell is past its fresh TTL but still servable. */
export function revalidateHomeLiteShell(env: AggregatorEnv, token: string, nowMs: number = Date.now()): Promise<void> {
  if (!shellIsUsable(nowMs) || shellIsFresh(nowMs)) return Promise.resolve();
  return startHomeLiteShellBuild(env, token, nowMs).then(() => undefined, () => undefined);
}

const ARCHIVE_SKIP_MAX = 500;
const NEWER_THAN_POOL_MAX = 50;

function cappedIds(first: readonly string[], rest: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of [...first, ...rest]) {
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= ARCHIVE_SKIP_MAX) break;
  }
  return out;
}

function newestCreatedAt(pool: readonly PoolPost[]): string | null {
  let newest: string | null = null;
  for (const post of pool) {
    if (newest === null || post.created_at > newest) newest = post.created_at;
  }
  return newest;
}

/** Posts newer than the cached pool. Missing function or a bad answer → none (the pool still serves). */
async function postsNewerThan(env: AggregatorEnv, token: string, after: string): Promise<PoolPost[]> {
  try {
    const result = await callUserRpc('feed_posts_since', { p_after: after }, token, env, { get: true });
    if (!result.ok || !Array.isArray(result.data)) return [];
    const rows: PoolPost[] = [];
    for (const row of result.data) {
      if (!row || typeof row !== 'object') continue;
      const post = row as PoolPost;
      if (typeof post.id === 'string' && typeof post.created_at === 'string') rows.push(post);
      if (rows.length >= NEWER_THAN_POOL_MAX) break;
    }
    return rows;
  } catch {
    return [];
  }
}

/**
 * One page of approved posts older than the ranked head. Null when the function is not
 * deployed or the call fails — the caller keeps the head instead of blanking Home.
 */
async function loadArchive(
  env: AggregatorEnv,
  token: string,
  exclude: readonly string[],
  before: string | null,
  beforeId: string | null,
): Promise<{ id: string; created_at: string }[] | null> {
  try {
    const result = await callUserRpc('feed_home_archive', {
      p_before: before,
      p_before_id: beforeId,
      p_exclude: exclude.slice(0, ARCHIVE_SKIP_MAX),
      p_limit: HOME_PAGE_SIZE,
    }, token, env);
    if (result.status === 404 || !result.ok || !Array.isArray(result.data)) return null;
    const rows: { id: string; created_at: string }[] = [];
    for (const row of result.data) {
      if (!row || typeof row !== 'object') continue;
      const id = (row as { id?: unknown }).id;
      const created_at = (row as { created_at?: unknown }).created_at;
      if (typeof id === 'string' && typeof created_at === 'string') rows.push({ id, created_at });
    }
    return rows;
  } catch {
    return null;
  }
}

async function withPostsNewerThan(env: AggregatorEnv, token: string, pool: readonly PoolPost[]): Promise<PoolPost[]> {
  const since = newestCreatedAt(pool) ?? '1970-01-01T00:00:00.000Z';
  const newer = await postsNewerThan(env, token, since);
  if (newer.length === 0) return pool as PoolPost[];
  const known = new Set(pool.map((post) => post.id));
  const fresh = newer.filter((post) => !known.has(post.id));
  return fresh.length === 0 ? pool as PoolPost[] : [...fresh, ...pool];
}

/** Next ranked page, or the first archive page once the frozen head is finished. */
function cursorAfterRanked(sessionId: string, nextOffset: number, rankedLength: number, page: number, turismo: string | null): HomeCursor {
  if (nextOffset < rankedLength) return { v: 1, s: sessionId, o: nextOffset, p: page, t: turismo };
  return { v: 1, s: sessionId, o: rankedLength, p: page, t: turismo, a: 1, bc: null, bi: null };
}

function page0PayloadFromShell(shell: Omit<HomeLiteShell, 'page0Json' | 'page0Etag' | 'postsById'>, nowMs: number): HomePagePayload {
  const posts = shell.page0Posts;
  const nextOffset = HOME_PAGE_SIZE;
  const nextTurismoCursor = shell.shared.turismo.length > 0
    ? String((shell.shared.turismo[shell.shared.turismo.length - 1] as { created_at?: unknown }).created_at ?? '') || null
    : null;
  const cursor = cursorAfterRanked(HOME_LITE_SESSION_ID, nextOffset, shell.ranked.length, 1, nextTurismoCursor);
  const reasonWindow = Object.fromEntries(shell.ranked.slice(0, 20).map((item) => [item.id, item.reason]));
  return {
    cursor: cursor ? encodeCursor(cursor) : null,
    page: { ...shell.shared, posts, journeys: shell.shared.journeys },
    overlay: {
      stamped: [], reposted: [], saved: [], blocked: [],
      order: posts.map((card) => card.id),
      story_order: shell.stories.map((story) => story.id),
    },
    stories: shell.stories,
    shorts: { rows: shell.shorts, tokens: {}, ttl: SHORTS_HARD_LIMITS.PLAYBACK_TOKEN_TTL },
    reasons: Object.fromEntries(posts.map((card) => [card.id, reasonWindow[card.id] ?? 'recent'])),
    personalized: false,
    generatedAt: new Date(nowMs).toISOString(),
  };
}

async function buildHomeLiteShell(env: AggregatorEnv, token: string, nowMs: number): Promise<HomeLiteShell> {
  const [settings, postPool, storyPool, shortPool, shared] = await Promise.all([
    loadRankerSettings(env, token),
    loadPostPool(env, token),
    loadStoryPool(env, token),
    loadShortPool(env, token),
    loadFeedPage(env, token, 0, null).catch(() => EMPTY_PAGE),
  ]);
  const vector = coldViewerVector('lite-shell');
  const pool = await withPostsNewerThan(env, token, postPool);
  const cut = selectPostCandidates(pool, HOME_LITE_SESSION_MAX_IDS);
  const ranked = rankPosts(cut, vector, settings, { nowMs }, []).slice(0, HOME_LITE_SESSION_MAX_IDS);
  const cardIds = ranked.slice(0, 100).map((item) => item.id);
  const cards = new Map<string, FeedCard>();
  for (let i = 0; i < cardIds.length; i += 50) {
    const batch = await hydratePosts(env, token, cardIds.slice(i, i + 50), { deferWrites: true });
    for (const [id, card] of batch) cards.set(id, card);
  }
  const pageIds = cardIds.slice(0, HOME_PAGE_SIZE);
  const page0Posts = pageIds.map((id) => cards.get(id)).filter((card): card is FeedCard => Boolean(card));
  const shorts = rankViralShorts(shortPool, vector, settings, { nowMs, exclude: [], limit: HOME_SHORTS_LIMIT });
  const storyById = new Map(storyPool.map((story) => [story.id, story]));
  const stories = rankStories(storyPool, vector, settings, { nowMs })
    .map((item) => storyById.get(item.id))
    .filter((story): story is PoolStory => Boolean(story))
    .slice(0, HOME_STORIES_LIMIT);
  const base = { at: nowMs, ranked, page0Posts, stories, shorts, shared };
  const payload = page0PayloadFromShell(base, nowMs);
  return {
    ...base,
    postsById: Object.fromEntries(cards),
    page0Json: JSON.stringify(payload),
    page0Etag: `"lite-${postsOrEmpty(page0Posts)}-${page0Posts.length}"`,
  };
}

function postsOrEmpty(posts: FeedCard[]): string {
  return posts[0]?.id ?? '0';
}

function publishHomeLiteShell(env: AggregatorEnv, shell: HomeLiteShell): void {
  homeLiteShell = shell;
  const key = cacheKeys.homeLiteShell();
  void coloPut(key, shell, 60).catch(() => undefined);
  void cacheSet(env, key, shell, HOME_LITE_SHELL_STALE_MS / 1000, 'home_lite_shell').catch(() => undefined);
}

function isHomeLiteShell(value: unknown): value is HomeLiteShell {
  if (!value || typeof value !== 'object') return false;
  const shell = value as HomeLiteShell;
  return typeof shell.at === 'number'
    && typeof shell.page0Json === 'string'
    && typeof shell.page0Etag === 'string'
    && Array.isArray(shell.ranked)
    && Array.isArray(shell.page0Posts)
    && !!shell.postsById && typeof shell.postsById === 'object';
}

async function readSharedHomeLiteShell(env: AggregatorEnv, nowMs: number): Promise<HomeLiteShell | null> {
  const key = cacheKeys.homeLiteShell();
  const colo = await coloGet(key, isHomeLiteShell);
  const hit = colo ?? await cacheGet(env, key, isHomeLiteShell, 'home_lite_shell');
  if (!hit || nowMs - hit.at >= HOME_LITE_SHELL_STALE_MS) return null;
  if (!colo) void coloPut(key, hit, 60).catch(() => undefined);
  return hit;
}

async function loadHomeLiteShell(
  env: AggregatorEnv,
  token: string,
  nowMs: number,
  warmOnly = false,
): Promise<HomeLiteShell> {
  if (shellIsFresh(nowMs)) return homeLiteShell!;
  if (shellIsUsable(nowMs)) {
    if (!warmOnly) void startHomeLiteShellBuild(env, token, nowMs).catch(() => undefined);
    return homeLiteShell!;
  }
  const shared = await readSharedHomeLiteShell(env, nowMs);
  if (shared) {
    homeLiteShell = shared;
    if (!shellIsFresh(nowMs) && !warmOnly) void startHomeLiteShellBuild(env, token, nowMs).catch(() => undefined);
    return homeLiteShell;
  }
  if (warmOnly) throw new Error('home_lite_shell_cold');
  return startHomeLiteShellBuild(env, token, nowMs);
}

/**
 * Capacity fallback when the full assemble slot is saturated: cold shared ranking, no overlay
 * RPC, no Shorts playback mint, no Redis following/seen. Still authenticated; blocks are not
 * applied beyond an empty list (client may refresh for a personalized page).
 */
/**
 * The shared shell is the same posts for every account. When this viewer has already been
 * shown some of them, the first page becomes the newest approved posts that are not in
 * that seen list. A missing vector or a missing archive leaves the shell as it was.
 */
async function postsUnseenByViewer(env: AggregatorEnv, token: string, userId: string, payload: HomePagePayload): Promise<HomePagePayload> {
  let vector;
  try {
    vector = await loadViewerVector(env, token, userId);
  } catch {
    return payload;
  }
  let next = payload;
  const seen = vector.seenPosts.filter((id) => typeof id === 'string').slice(0, ARCHIVE_SKIP_MAX);
  const onPage = new Set(next.page.posts.map((post) => post.id));
  if (seen.length > 0 && seen.some((id) => onPage.has(id))) {
    const rows = await loadArchive(env, token, seen, null, null);
    if (rows && rows.length > 0) {
      const pageIds = rows.map((row) => row.id);
      const cards = await hydratePosts(env, token, pageIds);
      const posts = pageIds.map((id) => cards.get(id)).filter((card): card is FeedCard => Boolean(card));
      if (posts.length > 0) {
        const last = rows.length === HOME_PAGE_SIZE ? rows[rows.length - 1] : null;
        const cursor: HomeCursor | null = last
          ? { v: 1, s: HOME_LITE_SESSION_ID, o: 0, p: 0, t: null, a: 1, bc: last.created_at, bi: last.id }
          : null;
        next = {
          ...next,
          cursor: cursor ? encodeCursor(cursor) : null,
          page: { ...next.page, posts },
          overlay: { ...next.overlay, stamped: [], reposted: [], saved: [], order: posts.map((post) => post.id) },
          reasons: Object.fromEntries(posts.map((post) => [post.id, 'recent'])),
        };
      }
    }
  }
  const seenShorts = new Set((vector.seenShorts ?? []).filter((id) => typeof id === 'string'));
  if (seenShorts.size > 0 && next.shorts.rows.some((short) => seenShorts.has(short.id))) {
    try {
      const [pool, settings] = await Promise.all([loadShortPool(env, token), loadRankerSettings(env, token)]);
      const ranked = rankViralShorts(pool, vector, settings, { nowMs: Date.now(), exclude: [], limit: HOME_SHORTS_LIMIT });
      if (ranked.length > 0) next = { ...next, shorts: { ...next.shorts, rows: ranked } };
    } catch {
      // The shared row stays. A failed re-rank is not an empty Shorts strip.
    }
  }
  return next;
}

export async function assembleHomePageLite(input: AssembleInput): Promise<HomePagePayload> {
  const { env, token } = input;
  const now = input.now ?? Date.now;
  const nowMs = now();

  const decoded = decodeCursor(input.cursor);
  // Shared lite cursor: page from the isolate shell — never a per-viewer KV session.
  if (decoded?.s === HOME_LITE_SESSION_ID) {
    const shell = await loadHomeLiteShell(env, token, nowMs, input.warmOnly === true);
    if (decoded.a === 1) {
      let seen: string[] = [];
      try {
        seen = (await loadViewerVector(env, token, input.userId)).seenPosts;
      } catch { /* the shared head still bounds the page */ }
      const exclude = cappedIds(shell.ranked.map((item) => item.id), seen);
      const rows = (await loadArchive(env, token, exclude, decoded.bc ?? null, decoded.bi ?? null)) ?? [];
      const pageIds = rows.map((row) => row.id);
      const cards = await hydratePosts(env, token, pageIds);
      const posts = pageIds.map((id) => cards.get(id)).filter((card): card is FeedCard => Boolean(card));
      const last = rows.length === HOME_PAGE_SIZE ? rows[rows.length - 1] : null;
      const archiveCursor: HomeCursor | null = last
        ? { v: 1, s: HOME_LITE_SESSION_ID, o: shell.ranked.length, p: decoded.p, t: decoded.t, a: 1, bc: last.created_at, bi: last.id }
        : null;
      return {
        cursor: archiveCursor ? encodeCursor(archiveCursor) : null,
        page: { posts, turismo: [], journeys: [], events: [], help: [] },
        overlay: { stamped: [], reposted: [], saved: [], blocked: [], order: posts.map((card) => card.id), story_order: [] },
        stories: [],
        shorts: { rows: [], tokens: {}, ttl: SHORTS_HARD_LIMITS.PLAYBACK_TOKEN_TTL },
        reasons: Object.fromEntries(posts.map((card) => [card.id, 'recent'])),
        personalized: false,
        generatedAt: new Date(nowMs).toISOString(),
      };
    }
    const offset = decoded.o;
    const pageIds = shell.ranked.slice(offset, offset + HOME_PAGE_SIZE).map((item) => item.id);
    let posts: FeedCard[];
    if (offset === 0) {
      posts = shell.page0Posts;
    } else {
      const known = shell.postsById ?? {};
      const ready = pageIds.map((id) => known[id]).filter((card): card is FeedCard => Boolean(card));
      if (ready.length === pageIds.length) {
        posts = ready;
      } else {
        const cards = await hydratePosts(env, token, pageIds);
        posts = pageIds.map((id) => known[id] ?? cards.get(id)).filter((card): card is FeedCard => Boolean(card));
      }
    }
    const shared = offset === 0
      ? shell.shared
      : await loadFeedPage(env, token, decoded.p, decoded.t).catch(() => EMPTY_PAGE);
    const nextOffset = offset + HOME_PAGE_SIZE;
    const nextTurismoCursor = shared.turismo.length > 0
      ? String((shared.turismo[shared.turismo.length - 1] as { created_at?: unknown }).created_at ?? decoded.t ?? '') || null
      : decoded.t;
    const cursor = cursorAfterRanked(HOME_LITE_SESSION_ID, nextOffset, shell.ranked.length, decoded.p + 1, nextTurismoCursor);
    const reasonWindow = Object.fromEntries(shell.ranked.slice(0, 20).map((item) => [item.id, item.reason]));
    return {
      cursor: cursor ? encodeCursor(cursor) : null,
      page: { ...shared, posts, journeys: shared.journeys },
      overlay: {
        stamped: [], reposted: [], saved: [], blocked: [],
        order: posts.map((card) => card.id),
        story_order: offset === 0 ? shell.stories.map((story) => story.id) : [],
      },
      stories: offset === 0 ? shell.stories : [],
      shorts: {
        rows: offset === 0 ? shell.shorts : [],
        tokens: {},
        ttl: SHORTS_HARD_LIMITS.PLAYBACK_TOKEN_TTL,
      },
      reasons: Object.fromEntries(posts.map((card) => [card.id, reasonWindow[card.id] ?? 'recent'])),
      personalized: false,
      generatedAt: new Date(nowMs).toISOString(),
    };
  }

  const shell = await loadHomeLiteShell(env, token, nowMs, input.warmOnly === true);
  const payload = input.excludeShorts.length === 0
    ? JSON.parse(shell.page0Json) as HomePagePayload
    : page0PayloadFromShell(shell, nowMs);
  const exclude = new Set(input.excludeShorts);
  const withShorts = exclude.size === 0 ? payload : {
    ...payload,
    shorts: { ...payload.shorts, rows: payload.shorts.rows.filter((short) => !exclude.has(short.id)) },
  };
  return postsUnseenByViewer(env, token, input.userId, withShorts);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The account ids in `key` of shared rows the page carries (story/journey `user_id`), uuids only. */
function accountIdsOf(rows: readonly Record<string, unknown>[], key: string): string[] {
  return rows.map((row) => row[key]).filter((id): id is string => typeof id === 'string' && id.length > 0);
}

/** The journey ids the shared page carries: uuids only, each once. */
function journeyIdsOf(rows: readonly Record<string, unknown>[]): string[] {
  return Array.from(new Set(rows.map((row) => row.id).filter((id): id is string => typeof id === 'string' && UUID_RE.test(id))));
}

/** One `{id, likes_count, comments_count, reposts_count}` list into a map; malformed entries are skipped. */
function countsOf(value: unknown, wanted?: ReadonlySet<string>): Map<string, PostCounts> {
  const counts = new Map<string, PostCounts>();
  if (!Array.isArray(value)) return counts;
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const { id, likes_count, comments_count, reposts_count } = entry as Record<string, unknown>;
    if (typeof id === 'string' && (!wanted || wanted.has(id))
      && typeof likes_count === 'number' && typeof comments_count === 'number' && typeof reposts_count === 'number') {
      counts.set(id, { likes_count, comments_count, reposts_count });
    }
  }
  return counts;
}

/**
 * The `journeys` key of a three-argument feed_page_overlay answer, read POSITIVELY: an object
 * whose three lists are lists of strings. Anything else is null — the client then asks for the
 * journeys' state itself — never an empty answer that would show stamped journeys as unstamped.
 * Kept to the ids asked about, as the SQL answers.
 */
function journeyAnswerOf(value: unknown, asked: readonly string[]): JourneyAnswer | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (!isStringList(row.stamped) || !isStringList(row.reposted) || !isStringList(row.saved) || !Array.isArray(row.counts)) return null;
  const wanted = new Set(asked);
  const only = (ids: string[]) => Array.from(new Set(ids.filter((id) => wanted.has(id))));
  return { stamped: only(row.stamped), reposted: only(row.reposted), saved: only(row.saved), counts: countsOf(row.counts, wanted) };
}

/**
 * The viewer's likes/saves/blocks for the page, and the posts' live counters — ONE call.
 *
 * Block safety: never serve with an *empty* block list when the live check failed. Under DB
 * pressure (multi-k Home soaks) the overlay RPC times out — throw used to 503 the whole page
 * (~8k home_aggregator_failed leaf=overlay). Degrade instead: use the viewer's vector
 * excluded/suppressed authors as blocked (TTL-stale, never empty-unsafe) and empty stamps/saves
 * so the client can re-check engagement. A missing function (404 both paths) still disables the
 * aggregator. authorIds > OVERLAY_AUTHORS_MAX still throws (would be a partial block check).
 *
 * The journey part decides no visibility: when missing/malformed it is left out and the client asks.
 */
async function viewerOverlay(
  env: AggregatorEnv,
  token: string,
  postIds: string[],
  authorIds: string[],
  journeyIds: string[],
  fallbackBlocked: readonly string[],
): Promise<OverlayLists & { counts: Map<string, PostCounts>; journeys: JourneyAnswer | null }> {
  const degraded = {
    stamped: [] as string[],
    reposted: [] as string[],
    saved: [] as string[],
    blocked: Array.from(new Set(fallbackBlocked.filter((id) => typeof id === 'string' && id.length > 0))),
    counts: new Map<string, PostCounts>(),
    journeys: null as JourneyAnswer | null,
  };
  if (postIds.length === 0 && authorIds.length === 0 && journeyIds.length === 0) {
    return { ...degraded, blocked: [] };
  }
  if (authorIds.length > OVERLAY_AUTHORS_MAX) throw new LeafUnavailable('failed', 'overlay');
  const failed = { ok: false, status: 0, data: null as unknown };
  const pageArgs = { p_post_ids: postIds, p_author_ids: authorIds };
  // A page with journeys asks the three-argument overload (20261009271000): the same answer plus
  // the journeys' state and counters. Until it is deployed PostgREST answers 404 (from its schema
  // cache — no database work) and the two-argument call below is made exactly as before.
  // A 404 is remembered for JOURNEY_OVERLOAD_RECHECK_MS in this isolate, so a page does not pay
  // that extra round trip every time before the migration is applied.
  const askJourneys = journeyIds.length > 0 && journeyIds.length <= OVERLAY_JOURNEYS_MAX
    && Date.now() >= journeyOverloadMissingUntil;
  let result = askJourneys
    ? await callUserRpc('feed_page_overlay', { ...pageArgs, p_journey_ids: journeyIds }, token, env, { get: true }).catch(() => failed)
    : null;
  if (result?.status === 404) journeyOverloadMissingUntil = Date.now() + JOURNEY_OVERLOAD_RECHECK_MS;
  // feed_page_overlay (20261007120000) answers the lists AND the posts' live counters. While it
  // is absent (404) the function the Feed already calls per page answers the lists alone — rank
  // limits 0, because the ranking is the Worker's now. Neither there: nothing can be served.
  if (result === null || result.status === 404) {
    result = await callUserRpc('feed_page_overlay', pageArgs, token, env, { get: true }).catch(() => failed);
  }
  if (result.status === 404) {
    result = await callUserRpc('feed_viewer_overlay', {
      p_post_ids: postIds, p_author_ids: authorIds, p_rank_limit: 0, p_story_rank_limit: 0,
    }, token, env, { get: true }).catch(() => failed);
    if (result.status === 404) throw new LeafUnavailable('missing', 'overlay');
  }
  const row = result.ok && result.data && typeof result.data === 'object' && !Array.isArray(result.data)
    ? result.data as Record<string, unknown>
    : null;
  if (!row || !isStringList(row.blocked) || !isStringList(row.stamped) || !isStringList(row.reposted) || !isStringList(row.saved)) {
    return degraded;
  }
  const counts = countsOf(row.counts);
  const journeys = askJourneys ? journeyAnswerOf(row.journeys, journeyIds) : null;
  return { stamped: row.stamped, reposted: row.reposted, saved: row.saved, blocked: row.blocked, counts, journeys };
}

/** Playback tokens for the row, from the shared playback facts; a Short the facts refuse gets none. */
async function shortTokens(env: AggregatorEnv, token: string, shorts: readonly RankedShort[]): Promise<Record<string, { exp: number; sig: string }>> {
  const tokens: Record<string, { exp: number; sig: string }> = {};
  if (shorts.length === 0) return tokens;
  let facts: Map<string, PlaybackFact>;
  try {
    facts = await loadPlaybackFacts(env, shorts.map((short) => short.id), {
      resource: 'short_playback',
      keyFor: cacheKeys.shortPlayback,
      loadMissing: async (missing) => {
        const result = await callUserRpc('shorts_playback_facts', { p_ids: missing }, token, env, { get: true });
        if (!result.ok || !Array.isArray(result.data)) throw new Error('shorts_playback_facts');
        const loaded = new Map<string, PlaybackFact>();
        for (const row of result.data as Array<{ id?: unknown; author_user_id?: unknown }>) {
          if (typeof row.id === 'string' && typeof row.author_user_id === 'string') loaded.set(row.id, { playable: true, author: row.author_user_id });
        }
        return loaded;
      },
    });
  } catch {
    return tokens; // the row renders its placeholder tiles; the Shorts page mints on its own
  }
  // Fresh per-viewer block check — never mint a transferable HMAC from shared facts alone.
  // Fail-closed: if the check cannot answer, mint nothing for this Home Shorts row.
  const authorIds = Array.from(new Set(
    shorts.map((short) => short.author_user_id).filter((id): id is string => typeof id === 'string' && id.length > 0),
  ));
  let blocked = new Set<string>();
  if (authorIds.length > 0) {
    const blockCheck = await callUserRpc('rec_blocked_among', { p_ids: authorIds }, token, env, { get: true })
      .catch(() => ({ ok: false, status: 0, data: null as unknown }));
    if (!blockCheck.ok || !Array.isArray(blockCheck.data)) return tokens;
    blocked = new Set(blockCheck.data as string[]);
  }
  await Promise.all(shorts.map(async (short) => {
    const fact = facts.get(short.id);
    if (!fact?.playable) return;
    if (short.author_user_id && blocked.has(short.author_user_id)) return;
    tokens[short.id] = await mintPlaybackToken(short.id, env as unknown as Parameters<typeof mintPlaybackToken>[1]);
  }));
  return tokens;
}

/** A hydrated card as a ranking candidate: its counters, no topics — the social weight is what lifts it. */
function candidateFromCard(card: FeedCard): PoolPost {
  const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
  return {
    id: card.id,
    author_id: card.author_id ?? null,
    business_id: typeof card.business_id === 'string' ? card.business_id : null,
    created_at: card.created_at,
    likes_count: count(card.likes_count),
    comments_count: count(card.comments_count),
    reposts_count: count(card.reposts_count),
    topics: [],
    country_id: null,
  };
}

/**
 * The viewer's following list minus what the pool already holds, hydrated (colo → KV → one
 * RPC, and the cards stay cached for the page that will show them). Fail-open: the list is a
 * bonus, never a dependency.
 */
async function followingCandidates(env: AggregatorEnv, token: string, pool: readonly PoolPost[], following: readonly string[]): Promise<PoolPost[]> {
  if (following.length === 0) return [];
  const inPool = new Set(pool.map((post) => post.id));
  const missing = following.filter((id) => !inPool.has(id)).slice(0, FOLLOWING_MERGE_MAX);
  if (missing.length === 0) return [];
  let cards: Map<string, FeedCard>;
  try {
    cards = await hydratePosts(env, token, missing);
  } catch {
    return [];
  }
  return missing.map((id) => cards.get(id)).filter((card): card is FeedCard => Boolean(card)).map(candidateFromCard);
}

export async function assembleHomePage(input: AssembleInput): Promise<HomePagePayload> {
  const { env, token, userId } = input;
  const now = input.now ?? Date.now;
  const newId = input.newId ?? (() => crypto.randomUUID());
  const nowMs = now();

  const decoded = decodeCursor(input.cursor);
  const sharedPage = decoded?.p ?? 0;
  const turismoCursor = decoded?.t ?? null;
  const withRedis = followingListEnabled(env, userId);
  // Upstash REST can cost 400–700 ms; under soak that sits on page-0 critical path.
  // Fail open on latency the same way we fail open when Redis is down.
  const REDIS_BUDGET_MS = 80;
  const withRedisBudget = <T,>(promise: Promise<T>, fallback: T): Promise<T> =>
    Promise.race([
      promise,
      new Promise<T>((resolve) => setTimeout(() => resolve(fallback), REDIS_BUDGET_MS)),
    ]);

  const [settings, vector, postPool, storyPool, shortPool, shared, following] = await Promise.all([
    loadRankerSettings(env, token),
    loadViewerVector(env, token, userId),
    loadPostPool(env, token),
    loadStoryPool(env, token),
    loadShortPool(env, token),
    loadFeedPage(env, token, sharedPage, turismoCursor).catch(() => EMPTY_PAGE),
    // Only a new session ranks, so only page 0 reads the viewer's following list.
    withRedis && !decoded
      ? withRedisBudget(followingList(env, userId, FOLLOWING_MERGE_MAX), [])
      : Promise.resolve<string[]>([]),
  ]);

  // The session: page 0 (or an unknown/expired cursor) ranks and freezes; later pages read.
  let session: FeedSession | null = decoded ? await loadSession(env, userId, decoded.s) : null;
  let sessionId = decoded?.s ?? null;
  let offset = decoded?.o ?? 0;
  let archiveRows: { id: string; created_at: string }[] | null = null;
  let continuingArchive = false;
  if (!session) {
    const pool = await withPostsNewerThan(env, token, postPool);
    const extra = await followingCandidates(env, token, pool, following);
    // Rank/seen only the recent+viral cut (HOME_SESSION_MAX_IDS), not the full 20k shared pool —
    // mapping 20k ids + Redis SISMEMBER + dual sorts was the isolate OOM path under soak.
    const cut = selectPostCandidates(pool, HOME_SESSION_MAX_IDS);
    const shown = withRedis
      ? await seenAmong(env, userId, [...cut.map((post) => post.id), ...extra.map((post) => post.id)])
      : new Set<string>();
    const rankingVector = shown.size > 0 ? { ...vector, seenPosts: Array.from(new Set([...vector.seenPosts, ...shown])) } : vector;
    const ranked = rankPosts(cut, rankingVector, settings, { nowMs }, extra);
    const seenIds = new Set(rankingVector.seenPosts);
    const unseen = ranked.filter((item) => !seenIds.has(item.id));
    const head = (unseen.length > 0 ? unseen : ranked).slice(0, HOME_SESSION_MAX_IDS);
    const skip = cappedIds(head.map((item) => item.id), rankingVector.seenPosts);
    sessionId = newId();
    offset = 0;
    if (unseen.length === 0) {
      archiveRows = await loadArchive(env, token, skip, null, null);
      session = await storeSession(env, userId, sessionId, archiveRows === null ? head : [], vector.personalized === true, nowMs, skip);
    } else {
      session = await storeSession(env, userId, sessionId, head, vector.personalized === true, nowMs, skip);
    }
  } else if (decoded?.a === 1) {
    continuingArchive = true;
    archiveRows = (await loadArchive(env, token, session.skip ?? session.ids, decoded.bc ?? null, decoded.bi ?? null)) ?? [];
  }

  const pageIds = archiveRows
    ? archiveRows.map((row) => row.id)
    : session.ids.slice(offset, offset + HOME_PAGE_SIZE);
  const cards = await hydratePosts(env, token, pageIds);
  let posts = pageIds.map((id) => cards.get(id)).filter((card): card is FeedCard => Boolean(card));

  // Ranked before the overlay so its authors are block-checked with everyone else's.
  const rankedShorts = rankViralShorts(shortPool, vector, settings, { nowMs, exclude: input.excludeShorts, limit: HOME_SHORTS_LIMIT });
  const storyById = new Map(storyPool.map((story) => [story.id, story]));
  const storyOrder = rankStories(storyPool, vector, settings, { nowMs });
  // Only authors for content this page will show — not the whole story pool (was bloating
  // overlay RPC under soak and amplifying leaf=overlay failures).
  const storyAuthorIds = storyOrder
    .slice(0, HOME_STORIES_LIMIT)
    .map((item) => storyById.get(item.id)?.user_id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0);
  const authorIds = Array.from(new Set([
    ...posts.map((card) => card.author_id).filter((id): id is string => typeof id === 'string'),
    ...accountIdsOf(shared.turismo, 'user_id'),
    ...accountIdsOf(shared.journeys, 'user_id'),
    ...storyAuthorIds,
    ...rankedShorts.map((short) => short.author_user_id).filter((id): id is string => typeof id === 'string'),
  ]));
  const overlay = await viewerOverlay(
    env,
    token,
    posts.map((card) => card.id),
    authorIds,
    journeyIdsOf(shared.journeys),
    [...vector.excludedUsers, ...vector.suppressedAuthors],
  );
  // Live counters over the cached card: the card may be hours old, its numbers are from now.
  if (overlay.counts.size > 0) {
    posts = posts.map((card) => { const fresh = overlay.counts.get(card.id); return fresh ? { ...card, ...fresh } : card; });
  }
  // The same for the shared page's journeys (up to TTL.FEED_PAGE old). New rows for THIS
  // response only: the shared page itself is never touched.
  const journeyCounts = overlay.journeys?.counts;
  const journeys = journeyCounts && journeyCounts.size > 0
    ? shared.journeys.map((row) => {
      const fresh = typeof row.id === 'string' ? journeyCounts.get(row.id) : undefined;
      return fresh ? { ...row, ...fresh } : row;
    })
    : shared.journeys;

  const blocked = new Set([...overlay.blocked, ...vector.excludedUsers]);
  const stories = storyOrder
    .map((item) => storyById.get(item.id))
    .filter((story): story is PoolStory => Boolean(story) && !blocked.has(story!.user_id))
    .slice(0, HOME_STORIES_LIMIT);

  const shorts = rankedShorts.filter((short) => !short.author_user_id || !blocked.has(short.author_user_id));
  const tokens = await shortTokens(env, token, shorts);

  // Remember what was shown — after the response, fail-open, Redis only.
  if (withRedis && pageIds.length > 0) {
    const remember = markSeen(env, userId, pageIds).then(() => undefined, () => undefined);
    if (input.waitUntil) input.waitUntil(remember); else void remember;
  }

  const pageShared = continuingArchive ? EMPTY_PAGE : shared;
  const pageStories = continuingArchive ? [] : stories;
  const pageShorts = continuingArchive ? [] : shorts;
  const nextOffset = offset + HOME_PAGE_SIZE;
  const nextTurismoCursor = pageShared.turismo.length > 0
    ? String((pageShared.turismo[pageShared.turismo.length - 1] as { created_at?: unknown }).created_at ?? turismoCursor ?? '') || null
    : turismoCursor;
  const lastArchive = archiveRows && archiveRows.length > 0 ? archiveRows[archiveRows.length - 1] : null;
  const cursor: HomeCursor | null = archiveRows
    ? (archiveRows.length === HOME_PAGE_SIZE && lastArchive
      ? { v: 1, s: sessionId!, o: session.ids.length, p: sharedPage, t: nextTurismoCursor, a: 1, bc: lastArchive.created_at, bi: lastArchive.id }
      : null)
    : cursorAfterRanked(sessionId!, nextOffset, session.ids.length, sharedPage + 1, nextTurismoCursor);

  return {
    cursor: cursor ? encodeCursor(cursor) : null,
    page: { ...pageShared, posts, journeys: continuingArchive ? [] : journeys },
    overlay: {
      stamped: overlay.stamped, reposted: overlay.reposted, saved: overlay.saved, blocked: overlay.blocked,
      order: posts.map((card) => card.id), story_order: pageStories.map((story) => story.id),
      ...(overlay.journeys
        ? { journeys: { stamped: overlay.journeys.stamped, reposted: overlay.journeys.reposted, saved: overlay.journeys.saved } }
        : {}),
    },
    stories: pageStories,
    shorts: { rows: pageShorts, tokens: continuingArchive ? {} : tokens, ttl: SHORTS_HARD_LIMITS.PLAYBACK_TOKEN_TTL },
    reasons: Object.fromEntries(posts.map((card) => [card.id, session!.reasons[card.id] ?? 'recent'])),
    personalized: session.personalized,
    generatedAt: new Date(nowMs).toISOString(),
  };
}
