/**
 * The Home aggregator: one request assembles one Home page from the leaves.
 *
 *   browser ── GET /api/home/page?cursor= ──▶ aggregator
 *                                              │ in parallel: ranker settings, the viewer's
 *                                              │ vector, the three pools, the shared page
 *                                              │ (stories/journeys/events/help — KV)
 *                                              ├─ rank the post pool for THIS viewer, in memory
 *                                              │  (page 0 freezes the order into a session the
 *                                              │  reader then pages through)
 *                                              ├─ hydrate the page's cards by id (colo → KV → one RPC)
 *                                              ├─ the viewer's likes/saves/blocks for those cards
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
 * WHAT STAYS AUTHORITATIVE IN POSTGRES. Everything: what is approved, who liked what, who
 * blocked whom, the viewer's preferences. The caches hold copies with short, declared
 * lifetimes (worker/cache/ttl.ts) and the rankings are recomputed from them; a wrong cache
 * entry can only ever mis-order or briefly show a stale counter, never grant access.
 */

import { loadFeedPage, type FeedPagePayload } from '../cache/feed';
import { loadPlaybackFacts, type PlaybackFact } from '../cache/playback';
import { cacheKeys } from '../cache/keys';
import { callUserRpc } from '../supabaseRpc';
import { mintPlaybackToken, SHORTS_HARD_LIMITS } from '../shorts';
import {
  hydratePosts, loadPostPool, loadRankerSettings, loadSession, loadShortPool, loadStoryPool, loadViewerVector,
  storeSession, type FeedCard, type FeedSession, type LeavesEnv,
} from './leaves';
import {
  decodeCursor, encodeCursor, rankPosts, rankStories, rankViralShorts,
  type HomeCursor, type PoolStory, type RankedShort,
} from './ranker';

export const HOME_PAGE_SIZE = 20;
export const HOME_STORIES_LIMIT = 12;
export const HOME_SHORTS_LIMIT = 6;
/** How many ranked ids one session holds: five pages of twenty is where the Feed says "caught up". */
export const HOME_SESSION_MAX_IDS = 200;

export type AggregatorEnv = LeavesEnv & { SIGNING_SECRET: string };

export interface HomeOverlay {
  stamped: string[];
  reposted: string[];
  saved: string[];
  blocked: string[];
  /** The page's post ids in rank order — the client applies it within the page's slots. */
  order: string[];
  /** The strip's story ids in rank order. */
  story_order: string[];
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
  now?: () => number;
  newId?: () => string;
}

const EMPTY_PAGE: FeedPagePayload = { posts: [], turismo: [], journeys: [], events: [], help: [] };

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

async function viewerOverlay(env: AggregatorEnv, token: string, postIds: string[], authorIds: string[]): Promise<Omit<HomeOverlay, 'order' | 'story_order'>> {
  const empty = { stamped: [], reposted: [], saved: [], blocked: [] };
  if (postIds.length === 0 && authorIds.length === 0) return empty;
  // Rank limits 0: the ranking is the Worker's now. The function is the one the client already
  // calls per page, so what it answers is exactly what the Feed expects.
  const result = await callUserRpc('feed_viewer_overlay', {
    p_post_ids: postIds, p_author_ids: authorIds, p_rank_limit: 0, p_story_rank_limit: 0,
  }, token, env).catch(() => ({ ok: false, status: 0, data: null }));
  if (!result.ok || !result.data || typeof result.data !== 'object') return empty;
  const row = result.data as Record<string, unknown>;
  return {
    stamped: isStringList(row.stamped) ? row.stamped : [],
    reposted: isStringList(row.reposted) ? row.reposted : [],
    saved: isStringList(row.saved) ? row.saved : [],
    blocked: isStringList(row.blocked) ? row.blocked : [],
  };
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
        const result = await callUserRpc('shorts_playback_facts', { p_ids: missing }, token, env);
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
  await Promise.all(shorts.map(async (short) => {
    const fact = facts.get(short.id);
    // The pool holds only public Shorts and the ranker already removed blocked authors, so a
    // playable fact is the whole authorization here — the same decision the token route makes.
    if (fact?.playable) tokens[short.id] = await mintPlaybackToken(short.id, env as unknown as Parameters<typeof mintPlaybackToken>[1]);
  }));
  return tokens;
}

export async function assembleHomePage(input: AssembleInput): Promise<HomePagePayload> {
  const { env, token, userId } = input;
  const now = input.now ?? Date.now;
  const newId = input.newId ?? (() => crypto.randomUUID());
  const nowMs = now();

  const decoded = decodeCursor(input.cursor);
  const sharedPage = decoded?.p ?? 0;
  const turismoCursor = decoded?.t ?? null;

  const [settings, vector, postPool, storyPool, shortPool, shared] = await Promise.all([
    loadRankerSettings(env, token),
    loadViewerVector(env, token, userId),
    loadPostPool(env, token),
    loadStoryPool(env, token),
    loadShortPool(env, token),
    loadFeedPage(env, token, sharedPage, turismoCursor).catch(() => EMPTY_PAGE),
  ]);

  // The session: page 0 (or an unknown/expired cursor) ranks and freezes; later pages read.
  let session: FeedSession | null = decoded ? await loadSession(env, userId, decoded.s) : null;
  let sessionId = decoded?.s ?? null;
  let offset = decoded?.o ?? 0;
  if (!session) {
    const ranked = rankPosts(postPool, vector, settings, { nowMs }).slice(0, HOME_SESSION_MAX_IDS);
    sessionId = newId();
    offset = 0;
    session = await storeSession(env, userId, sessionId, ranked, vector.personalized === true, nowMs);
  }

  const pageIds = session.ids.slice(offset, offset + HOME_PAGE_SIZE);
  const cards = await hydratePosts(env, token, pageIds);
  const posts = pageIds.map((id) => cards.get(id)).filter((card): card is FeedCard => Boolean(card));

  const authorIds = Array.from(new Set([
    ...posts.map((card) => card.author_id).filter((id): id is string => typeof id === 'string'),
    ...storyPool.map((story) => story.user_id),
  ]));
  const [overlayBase, storyOrder] = await Promise.all([
    viewerOverlay(env, token, posts.map((card) => card.id), authorIds),
    Promise.resolve(rankStories(storyPool, vector, settings, { nowMs })),
  ]);

  const blocked = new Set([...overlayBase.blocked, ...vector.excludedUsers]);
  const storyById = new Map(storyPool.map((story) => [story.id, story]));
  const stories = storyOrder
    .map((item) => storyById.get(item.id))
    .filter((story): story is PoolStory => Boolean(story) && !blocked.has(story!.user_id))
    .slice(0, HOME_STORIES_LIMIT);

  const shorts = rankViralShorts(shortPool, vector, settings, { nowMs, exclude: input.excludeShorts, limit: HOME_SHORTS_LIMIT })
    .filter((short) => !short.author_user_id || !blocked.has(short.author_user_id));
  const tokens = await shortTokens(env, token, shorts);

  const nextOffset = offset + HOME_PAGE_SIZE;
  const nextTurismoCursor = shared.turismo.length > 0
    ? String((shared.turismo[shared.turismo.length - 1] as { created_at?: unknown }).created_at ?? turismoCursor ?? '') || null
    : turismoCursor;
  const cursor: HomeCursor | null = nextOffset < session.ids.length
    ? { v: 1, s: sessionId!, o: nextOffset, p: sharedPage + 1, t: nextTurismoCursor }
    : null;

  return {
    cursor: cursor ? encodeCursor(cursor) : null,
    page: { ...shared, posts },
    overlay: { ...overlayBase, order: posts.map((card) => card.id), story_order: stories.map((story) => story.id) },
    stories,
    shorts: { rows: shorts, tokens, ttl: SHORTS_HARD_LIMITS.PLAYBACK_TOKEN_TTL },
    reasons: Object.fromEntries(posts.map((card) => [card.id, session!.reasons[card.id] ?? 'recent'])),
    personalized: session.personalized,
    generatedAt: new Date(nowMs).toISOString(),
  };
}
