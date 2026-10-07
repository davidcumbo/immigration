/**
 * The leaves — where the Home aggregator gets its material, and from which tier.
 *
 *   shared, same for every viewer           colo cache → KV → one RPC (as the caller)
 *     ranker settings, the three pools,
 *     hydrated cards by id
 *   per viewer                              KV (keyed by the verified account id) → one RPC
 *     the interest vector, a ranked session
 *
 * Every RPC behind a shared leaf is viewer-independent by construction (see
 * supabase/migrations/20261007110000): the entry a viewer warms is the entry every viewer may
 * read. The caller's own JWT is used all the same, never a service key — if a function is ever
 * tightened, the cache degrades instead of leaking.
 *
 * A leaf that is MISSING (the migration not yet applied: PostgREST answers 404 PGRST202) throws
 * LeafUnavailable('missing'); the route turns that into "aggregator off" and the client keeps
 * today's path. Any other failure throws LeafUnavailable('failed').
 */

import { cacheGet, cacheSet, cacheDelete } from '../cache/cache';
import { cacheKeys } from '../cache/keys';
import type { RedisEnv } from '../cache/redis';
import { TTL } from '../cache/ttl';
import { callUserRpc, type SupabaseRpcEnv } from '../supabaseRpc';
import { coloGet, coloPut } from './edgeCache';
import type { PoolPost, PoolShort, PoolStory, RankedItem, RankerSettings, ViewerVector } from './ranker';

export type LeavesEnv = RedisEnv & SupabaseRpcEnv & { SUPABASE_SERVICE_ROLE_KEY?: string };

export class LeafUnavailable extends Error {
  constructor(readonly reason: 'missing' | 'failed', readonly leaf: string) {
    super(`${leaf}_${reason}`);
    this.name = 'LeafUnavailable';
  }
}

/** Colo entries live a minute: the Cache API cannot be purged per key, so this bounds staleness. */
const COLO_TTL_SECONDS = 60;
export const POOL_SIZES = Object.freeze({ posts: 400, stories: 100, shorts_viral: 60 });
export const HYDRATE_BATCH_MAX = 50;

export type FeedPool = 'posts' | 'stories' | 'shorts_viral';
export const FEED_POOLS: readonly FeedPool[] = ['posts', 'stories', 'shorts_viral'];

// ── Validators ──────────────────────────────────────────────────────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string');
const isNumberMap = (value: unknown): value is Record<string, number> =>
  isRecord(value) && Object.values(value).every((item) => typeof item === 'number');

export function isRankerSettings(value: unknown): value is RankerSettings {
  return isRecord(value)
    && typeof value.recommendations_enabled === 'boolean'
    && isRecord(value.weights) && isRecord(value.limits) && isRecord(value.surfaces)
    && typeof value.shorts_enabled === 'boolean' && isRecord(value.shorts_ranking);
}

export function isPoolPost(value: unknown): value is PoolPost {
  return isRecord(value) && typeof value.id === 'string' && UUID_RE.test(value.id)
    && typeof value.created_at === 'string'
    && (value.author_id === null || typeof value.author_id === 'string')
    && (value.business_id === null || typeof value.business_id === 'string')
    && isStringList(value.topics)
    && (value.country_id === null || typeof value.country_id === 'string');
}

export function isPoolStory(value: unknown): value is PoolStory {
  return isRecord(value) && typeof value.id === 'string' && UUID_RE.test(value.id)
    && typeof value.user_id === 'string' && typeof value.created_at === 'string'
    && isStringList(value.topics) && isStringList(value.author_groups)
    && typeof value.recent_views === 'number';
}

export function isPoolShort(value: unknown): value is PoolShort {
  return isRecord(value) && typeof value.id === 'string' && UUID_RE.test(value.id)
    && typeof value.business_page_id === 'string' && typeof value.created_at === 'string'
    && typeof value.quality_score === 'number' && typeof value.is_sponsored === 'boolean';
}

const isPostPool = (value: unknown): value is PoolPost[] => Array.isArray(value) && value.every(isPoolPost);
const isStoryPool = (value: unknown): value is PoolStory[] => Array.isArray(value) && value.every(isPoolStory);
const isShortPool = (value: unknown): value is PoolShort[] => Array.isArray(value) && value.every(isPoolShort);

export function isViewerVector(value: unknown): value is ViewerVector {
  return isRecord(value) && typeof value.userId === 'string' && typeof value.personalized === 'boolean'
    && isNumberMap(value.topic) && isNumberMap(value.country)
    && isStringList(value.followedBusinesses) && isStringList(value.followedUsers) && isStringList(value.joinedGroups)
    && isStringList(value.excludedUsers) && isStringList(value.seenPosts) && isStringList(value.seenStories)
    && isStringList(value.shortsHidden) && isStringList(value.likedShorts) && isStringList(value.savedShorts)
    && isNumberMap(value.storyAuthorsEngaged);
}

/** A hydrated card, as get_cached_feed_page / feed_hydrate_posts build it. */
export type FeedCard = Record<string, unknown> & { id: string; created_at: string; author_id: string | null };
export function isFeedCard(value: unknown): value is FeedCard {
  return isRecord(value) && typeof value.id === 'string' && UUID_RE.test(value.id) && typeof value.created_at === 'string';
}

export interface FeedSession {
  ids: string[];
  reasons: Record<string, string>;
  personalized: boolean;
  createdAt: number;
}
export function isFeedSession(value: unknown): value is FeedSession {
  return isRecord(value) && isStringList(value.ids) && isRecord(value.reasons)
    && typeof value.personalized === 'boolean' && typeof value.createdAt === 'number';
}

// ── RPC plumbing ────────────────────────────────────────────────────────────────────────────

async function rpc<T>(env: LeavesEnv, token: string, fn: string, args: Record<string, unknown>, validate: (value: unknown) => value is T, leaf: string): Promise<T> {
  let result: { ok: boolean; status: number; data: unknown };
  try {
    result = await callUserRpc(fn, args, token, env);
  } catch {
    throw new LeafUnavailable('failed', leaf);
  }
  if (result.status === 404) throw new LeafUnavailable('missing', leaf);
  if (!result.ok || !validate(result.data)) throw new LeafUnavailable('failed', leaf);
  return result.data;
}

/** Shared leaf: colo → KV → RPC, writing back on the way up. */
async function sharedLeaf<T>(
  env: LeavesEnv, token: string,
  spec: { name: string; key: string; ttl: number; validate: (value: unknown) => value is T; fn: string; args: Record<string, unknown> },
): Promise<T> {
  const local = await coloGet(spec.key, spec.validate);
  if (local !== null) return local;
  const warm = await cacheGet(env, spec.key, spec.validate, spec.name);
  if (warm !== null) {
    void coloPut(spec.key, warm, COLO_TTL_SECONDS);
    return warm;
  }
  const fresh = await rpc(env, token, spec.fn, spec.args, spec.validate, spec.name);
  await Promise.all([cacheSet(env, spec.key, fresh, spec.ttl, spec.name), coloPut(spec.key, fresh, COLO_TTL_SECONDS)]);
  return fresh;
}

// ── The shared leaves ───────────────────────────────────────────────────────────────────────

export const loadRankerSettings = (env: LeavesEnv, token: string) => sharedLeaf(env, token, {
  name: 'feed_ranker_settings', key: cacheKeys.feedRankerSettings(), ttl: TTL.FEED_RANKER_SETTINGS,
  validate: isRankerSettings, fn: 'feed_ranker_settings', args: {},
});

export const loadPostPool = (env: LeavesEnv, token: string) => sharedLeaf(env, token, {
  name: 'feed_pool_posts', key: cacheKeys.feedPool('posts'), ttl: TTL.FEED_POOL,
  validate: isPostPool, fn: 'feed_pool_posts', args: { p_limit: POOL_SIZES.posts },
});

export const loadStoryPool = (env: LeavesEnv, token: string) => sharedLeaf(env, token, {
  name: 'feed_pool_stories', key: cacheKeys.feedPool('stories'), ttl: TTL.FEED_POOL,
  validate: isStoryPool, fn: 'feed_pool_stories', args: { p_limit: POOL_SIZES.stories },
});

export const loadShortPool = (env: LeavesEnv, token: string) => sharedLeaf(env, token, {
  name: 'feed_pool_shorts_viral', key: cacheKeys.feedPool('shorts_viral'), ttl: TTL.FEED_POOL,
  validate: isShortPool, fn: 'feed_pool_shorts_viral', args: { p_limit: POOL_SIZES.shorts_viral },
});

// ── The per-viewer leaves ───────────────────────────────────────────────────────────────────

export async function loadViewerVector(env: LeavesEnv, token: string, userId: string): Promise<ViewerVector> {
  const key = cacheKeys.feedViewer(userId);
  const cached = await cacheGet(env, key, isViewerVector, 'feed_viewer_vector');
  if (cached && cached.userId === userId) return cached;
  const fresh = await rpc(env, token, 'feed_viewer_vector', {}, isViewerVector, 'feed_viewer_vector');
  // Defence in depth against a routing bug: a vector that names another account is never kept.
  if (fresh.userId !== userId) throw new LeafUnavailable('failed', 'feed_viewer_vector');
  await cacheSet(env, key, fresh, TTL.FEED_VIEWER_VECTOR, 'feed_viewer_vector');
  return fresh;
}

/** After a toggle the Worker handled itself (Short like/save, business follow): re-read next time. */
export async function invalidateViewerVector(env: LeavesEnv, userId: string): Promise<void> {
  await cacheDelete(env, cacheKeys.feedViewer(userId), 'feed_viewer_vector');
}

export async function loadSession(env: LeavesEnv, userId: string, sessionId: string): Promise<FeedSession | null> {
  return cacheGet(env, cacheKeys.feedSession(userId, sessionId), isFeedSession, 'feed_session');
}

export async function storeSession(env: LeavesEnv, userId: string, sessionId: string, ranked: readonly RankedItem[], personalized: boolean, now: number): Promise<FeedSession> {
  const session: FeedSession = {
    ids: ranked.map((item) => item.id),
    reasons: Object.fromEntries(ranked.map((item) => [item.id, item.reason])),
    personalized,
    createdAt: now,
  };
  await cacheSet(env, cacheKeys.feedSession(userId, sessionId), session, TTL.FEED_SESSION, 'feed_session');
  return session;
}

// ── Hydration ───────────────────────────────────────────────────────────────────────────────

/**
 * Cards for a page of ids: colo, then KV, then ONE RPC for whatever is left. Ids the database
 * no longer returns (deleted, un-approved since the pool was built) are simply absent.
 */
export async function hydratePosts(env: LeavesEnv, token: string, ids: readonly string[]): Promise<Map<string, FeedCard>> {
  const unique = Array.from(new Set(ids)).slice(0, HYDRATE_BATCH_MAX);
  const cards = new Map<string, FeedCard>();
  if (unique.length === 0) return cards;

  const local = await Promise.all(unique.map((id) => coloGet(cacheKeys.feedPost(id), isFeedCard)));
  const afterColo: string[] = [];
  unique.forEach((id, index) => { const hit = local[index]; if (hit) cards.set(id, hit); else afterColo.push(id); });
  if (afterColo.length === 0) return cards;

  const warm = await Promise.all(afterColo.map((id) => cacheGet(env, cacheKeys.feedPost(id), isFeedCard, 'feed_post')));
  const missing: string[] = [];
  afterColo.forEach((id, index) => {
    const hit = warm[index];
    if (hit) { cards.set(id, hit); void coloPut(cacheKeys.feedPost(id), hit, COLO_TTL_SECONDS); }
    else missing.push(id);
  });
  if (missing.length === 0) return cards;

  const rows = await rpc(env, token, 'feed_hydrate_posts', { p_ids: missing }, (value): value is FeedCard[] => Array.isArray(value) && value.every(isFeedCard), 'feed_hydrate_posts');
  await Promise.all(rows.map((row) => {
    cards.set(row.id, row);
    return Promise.all([cacheSet(env, cacheKeys.feedPost(row.id), row, TTL.FEED_POST, 'feed_post'), coloPut(cacheKeys.feedPost(row.id), row, COLO_TTL_SECONDS)]);
  }));
  return cards;
}

/** A card changed (edited, moderated, deleted): forget it everywhere this colo can reach. */
export async function invalidatePost(env: LeavesEnv, postId: string): Promise<void> {
  await cacheDelete(env, cacheKeys.feedPost(postId), 'feed_post');
}

// ── Background refresh (cron) ───────────────────────────────────────────────────────────────

/**
 * Rebuilds the shared pools from the database so that a request almost never has to. Runs
 * with the service role because there is no viewer here — and the four functions it calls are
 * viewer-independent public reads, which is what makes that safe. One call each per tick.
 *
 * `only` restricts a run to the named pools: the FeedPoolRefresher Durable Object
 * (worker/feed/refresher.ts) rebuilds just the pool a database event touched, while the cron
 * rebuilds everything, settings included.
 */
export async function refreshFeedPools(env: LeavesEnv, doFetch: typeof fetch = fetch, only?: readonly FeedPool[]): Promise<{ refreshed: string[]; failed: string[] }> {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const refreshed: string[] = [];
  const failed: string[] = [];
  if (!key) return { refreshed, failed: ['no_service_role_key'] };
  const specs: Array<{ name: string; pool: FeedPool | null; key: string; ttl: number; fn: string; args: Record<string, unknown>; validate: (value: unknown) => boolean }> = [
    { name: 'feed_ranker_settings', pool: null, key: cacheKeys.feedRankerSettings(), ttl: TTL.FEED_RANKER_SETTINGS, fn: 'feed_ranker_settings', args: {}, validate: isRankerSettings },
    { name: 'feed_pool_posts', pool: 'posts', key: cacheKeys.feedPool('posts'), ttl: TTL.FEED_POOL, fn: 'feed_pool_posts', args: { p_limit: POOL_SIZES.posts }, validate: isPostPool },
    { name: 'feed_pool_stories', pool: 'stories', key: cacheKeys.feedPool('stories'), ttl: TTL.FEED_POOL, fn: 'feed_pool_stories', args: { p_limit: POOL_SIZES.stories }, validate: isStoryPool },
    { name: 'feed_pool_shorts_viral', pool: 'shorts_viral', key: cacheKeys.feedPool('shorts_viral'), ttl: TTL.FEED_POOL, fn: 'feed_pool_shorts_viral', args: { p_limit: POOL_SIZES.shorts_viral }, validate: isShortPool },
  ];
  const chosen = only ? specs.filter((spec) => spec.pool !== null && only.includes(spec.pool)) : specs;
  await Promise.all(chosen.map(async (spec) => {
    try {
      const response = await doFetch(`${env.SUPABASE_URL}/rest/v1/rpc/${spec.fn}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` },
        body: JSON.stringify(spec.args),
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) { await response.body?.cancel().catch(() => undefined); failed.push(spec.name); return; }
      const value = await response.json();
      if (!spec.validate(value)) { failed.push(spec.name); return; }
      await cacheSet(env, spec.key, value, spec.ttl, spec.name);
      refreshed.push(spec.name);
    } catch {
      failed.push(spec.name);
    }
  }));
  return { refreshed, failed };
}
