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
import { withoutStaffFields } from '../cache/sharedPostRow';
import { TTL } from '../cache/ttl';
import { edgeDbCall, type EdgeAnswer } from '../db/hyperdrive';
import { edgeShadowFor, edgeTransportFor, noteEdgeAnswer, type EdgeTransportEnv, type Transport } from '../db/transport';
import { recordDbCall, type DbOutcome } from '../platform/dbMetrics';
import { buildRpcRequest, callUserRpc, type SupabaseRpcEnv } from '../supabaseRpc';
import { coloGet, coloPut } from './edgeCache';
import type { PoolPost, PoolShort, PoolStory, RankedItem, RankerSettings, ViewerVector } from './ranker';

/** The edge transport fields ride along for the background refresh only; the request path never uses them. */
export type LeavesEnv = RedisEnv & SupabaseRpcEnv & EdgeTransportEnv & { SUPABASE_SERVICE_ROLE_KEY?: string };

export class LeafUnavailable extends Error {
  constructor(readonly reason: 'missing' | 'failed', readonly leaf: string) {
    super(`${leaf}_${reason}`);
    this.name = 'LeafUnavailable';
  }
}

/** Colo entries live a minute: the Cache API cannot be purged per key, so this bounds staleness. */
const COLO_TTL_SECONDS = 60;
/**
 * Isolate-process memo for shared leaves. Colo/KV still hold the bytes; this avoids
 * re-JSON.parse of a 20k post pool on every concurrent Home request in the same isolate
 * (dominant Worker OOM driver under multi-k page-0 soaks).
 */
const ISOLATE_SHARED_TTL_MS = 15_000;
const isolateShared = new Map<string, { at: number; value: unknown }>();
export function clearIsolateSharedLeavesForTests(): void {
  isolateShared.clear();
}
/**
 * Shared post pool size loaded into each isolate. SQL still allows up to 20k; the Worker
 * pulls the engagement-desc head only — a 20k JSON parse per isolate was the dominant OOM
 * under multi-k Home soaks (~50k+ "Worker exceeded memory limit" events).
 */
export const POOL_SIZES = Object.freeze({ posts: 800, stories: 60, shorts_viral: 40 });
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
    && isStringList(value.shortsHidden) && (value.seenShorts === undefined || isStringList(value.seenShorts))
    && isStringList(value.likedShorts) && isStringList(value.savedShorts)
    && (value.repostedShorts === undefined || isStringList(value.repostedShorts))
    && isNumberMap(value.storyAuthorsEngaged)
    && (value.endorsedAuthors === undefined || isStringList(value.endorsedAuthors));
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
  /** Ids already shown or seen, so the archive walk does not repeat them. */
  skip?: string[];
}
export function isFeedSession(value: unknown): value is FeedSession {
  return isRecord(value) && isStringList(value.ids) && isRecord(value.reasons)
    && typeof value.personalized === 'boolean' && typeof value.createdAt === 'number';
}

// ── RPC plumbing ────────────────────────────────────────────────────────────────────────────

async function rpc<T>(env: LeavesEnv, token: string, fn: string, args: Record<string, unknown>, validate: (value: unknown) => value is T, leaf: string): Promise<T> {
  let result: { ok: boolean; status: number; data: unknown };
  try {
    result = await callUserRpc(fn, args, token, env, { get: true });
  } catch {
    throw new LeafUnavailable('failed', leaf);
  }
  if (result.status === 404) throw new LeafUnavailable('missing', leaf);
  if (!result.ok || !validate(result.data)) throw new LeafUnavailable('failed', leaf);
  return result.data;
}

function rememberIsolateShared<T>(key: string, value: T): T {
  if (isolateShared.size >= 16) {
    const oldest = isolateShared.keys().next();
    if (!oldest.done) isolateShared.delete(oldest.value);
  }
  isolateShared.set(key, { at: Date.now(), value });
  return value;
}

/** Shared leaf: isolate memo → colo → KV → RPC, writing back on the way up. */
async function sharedLeaf<T>(
  env: LeavesEnv, token: string,
  spec: { name: string; key: string; ttl: number; validate: (value: unknown) => value is T; fn: string; args: Record<string, unknown> },
): Promise<T> {
  const memo = isolateShared.get(spec.key);
  if (memo && Date.now() - memo.at < ISOLATE_SHARED_TTL_MS && spec.validate(memo.value)) {
    return memo.value;
  }
  const local = await coloGet(spec.key, spec.validate);
  if (local !== null) return rememberIsolateShared(spec.key, local);
  const warm = await cacheGet(env, spec.key, spec.validate, spec.name);
  if (warm !== null) {
    void coloPut(spec.key, warm, COLO_TTL_SECONDS);
    return rememberIsolateShared(spec.key, warm);
  }
  const fresh = await rpc(env, token, spec.fn, spec.args, spec.validate, spec.name);
  await Promise.all([cacheSet(env, spec.key, fresh, spec.ttl, spec.name), coloPut(spec.key, fresh, COLO_TTL_SECONDS)]);
  return rememberIsolateShared(spec.key, fresh);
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

/** Non-personalized empty vector — Home still serves when viewer RPC is overloaded (soak/OOM). */
export function coldViewerVector(userId: string): ViewerVector {
  return {
    userId,
    personalized: false,
    cold: true,
    topic: {},
    country: {},
    followedBusinesses: [],
    joinedGroups: [],
    followedUsers: [],
    suppressedAuthors: [],
    suppressedCountries: [],
    suppressedTopics: [],
    suppressedEntities: [],
    excludedUsers: [],
    viewerCountry: null,
    seenPosts: [],
    seenStories: [],
    shortCategories: [],
    shortsHidden: [],
    likedShorts: [],
    savedShorts: [],
    repostedShorts: [],
    storyAuthorsEngaged: {},
    endorsedAuthors: [],
  };
}

export async function loadViewerVector(env: LeavesEnv, token: string, userId: string): Promise<ViewerVector> {
  const key = cacheKeys.feedViewer(userId);
  const cached = await cacheGet(env, key, isViewerVector, 'feed_viewer_vector');
  if (cached && cached.userId === userId) return cached;
  try {
    const fresh = await rpc(env, token, 'feed_viewer_vector', {}, isViewerVector, 'feed_viewer_vector');
    // Defence in depth against a routing bug: a vector that names another account is never kept.
    if (fresh.userId !== userId) throw new LeafUnavailable('failed', 'feed_viewer_vector');
    await cacheSet(env, key, fresh, TTL.FEED_VIEWER_VECTOR, 'feed_viewer_vector');
    return fresh;
  } catch (error) {
    // Fail open: engagement personalization waits; the shared pool still ranks by popularity.
    if (error instanceof LeafUnavailable && error.reason === 'missing') throw error;
    return coldViewerVector(userId);
  }
}

/** After a toggle the Worker handled itself (Short like/save, business follow): re-read next time. */
export async function invalidateViewerVector(env: LeavesEnv, userId: string): Promise<void> {
  await cacheDelete(env, cacheKeys.feedViewer(userId), 'feed_viewer_vector');
}

export async function loadSession(env: LeavesEnv, userId: string, sessionId: string): Promise<FeedSession | null> {
  return cacheGet(env, cacheKeys.feedSession(userId, sessionId), isFeedSession, 'feed_session');
}

export async function storeSession(env: LeavesEnv, userId: string, sessionId: string, ranked: readonly RankedItem[], personalized: boolean, now: number, skip?: readonly string[]): Promise<FeedSession> {
  // Reasons only for the first page worth — the response defaults missing keys to "recent".
  // Storing 2k–20k reason strings per session blew isolate memory under multi-k page-0 soaks.
  const reasonWindow = ranked.slice(0, 20);
  const session: FeedSession = {
    ids: ranked.map((item) => item.id),
    reasons: Object.fromEntries(reasonWindow.map((item) => [item.id, item.reason])),
    personalized,
    createdAt: now,
    ...(skip && skip.length > 0 ? { skip: skip.slice(0, 500) } : {}),
  };
  await cacheSet(env, cacheKeys.feedSession(userId, sessionId), session, TTL.FEED_SESSION, 'feed_session');
  return session;
}

// ── Hydration ───────────────────────────────────────────────────────────────────────────────

/**
 * Cards for a page of ids: colo, then KV, then ONE RPC for whatever is left. Ids the database
 * no longer returns (deleted, un-approved since the pool was built) are simply absent.
 *
 * No card keeps a staff-only field (sharedPostRow.ts): a cached copy that has one is served
 * without it and stored again, in the tier it came from, without it; a card from the RPC is
 * stored only without it.
 */
export async function hydratePosts(
  env: LeavesEnv,
  token: string,
  ids: readonly string[],
  options?: { deferWrites?: boolean },
): Promise<Map<string, FeedCard>> {
  const unique = Array.from(new Set(ids)).slice(0, HYDRATE_BATCH_MAX);
  const cards = new Map<string, FeedCard>();
  if (unique.length === 0) return cards;

  const writes: Promise<unknown>[] = [];
  const keep = (id: string, hit: FeedCard, restore: (card: FeedCard) => Promise<unknown>): FeedCard => {
    const card = withoutStaffFields(hit);
    cards.set(id, card);
    if (card !== hit) writes.push(restore(card));
    return card;
  };

  const local = await Promise.all(unique.map((id) => coloGet(cacheKeys.feedPost(id), isFeedCard)));
  const afterColo = unique.filter((id, index) => {
    const hit = local[index];
    if (hit) keep(id, hit, (clean) => coloPut(cacheKeys.feedPost(id), clean, COLO_TTL_SECONDS));
    return !hit;
  });

  const warm = afterColo.length === 0 ? []
    : await Promise.all(afterColo.map((id) => cacheGet(env, cacheKeys.feedPost(id), isFeedCard, 'feed_post')));
  let missing = afterColo.filter((id, index) => {
    const hit = warm[index];
    if (hit) {
      const card = keep(id, hit, (clean) => cacheSet(env, cacheKeys.feedPost(id), clean, TTL.FEED_POST, 'feed_post'));
      void coloPut(cacheKeys.feedPost(id), card, COLO_TTL_SECONDS);
    }
    return !hit;
  });

  // Redis post:data HASH — slim hydrate before Postgres (IDs + display fields only).
  if (missing.length > 0) {
    try {
      const { getPostDataMany, setPostData } = await import('../cache/redisStructures');
      const redisHits = await getPostDataMany(env, missing);
      const still: string[] = [];
      for (const id of missing) {
        const data = redisHits.get(id);
        if (data?.created_at && data.author_id !== undefined) {
          const card = withoutStaffFields({
            id,
            created_at: data.created_at,
            author_id: data.author_id || null,
            content: data.caption ?? null,
            image_url: data.media_url ?? null,
            likes_count: data.likes_count ? Number(data.likes_count) : 0,
            comments_count: data.comments_count ? Number(data.comments_count) : 0,
            topics: data.topics ?? null,
          } as FeedCard);
          cards.set(id, card);
          writes.push(cacheSet(env, cacheKeys.feedPost(id), card, TTL.FEED_POST, 'feed_post'), coloPut(cacheKeys.feedPost(id), card, COLO_TTL_SECONDS));
        } else {
          still.push(id);
        }
      }
      missing = still;
      // Touch setPostData import so tree-shaking keeps the binding used after RPC fills.
      void setPostData;
    } catch {
      // Redis miss/outage → Postgres below.
    }
  }

  if (missing.length > 0) {
    const rows = await rpc(env, token, 'feed_hydrate_posts', { p_ids: missing }, (value): value is FeedCard[] => Array.isArray(value) && value.every(isFeedCard), 'feed_hydrate_posts');
    for (const row of rows) {
      const card = withoutStaffFields(row);
      cards.set(card.id, card);
      writes.push(cacheSet(env, cacheKeys.feedPost(card.id), card, TTL.FEED_POST, 'feed_post'), coloPut(cacheKeys.feedPost(card.id), card, COLO_TTL_SECONDS));
      // Seed Redis HASH for the next viewer (fail-open). Level 3 enqueue when cheap classify is empty.
      void import('../cache/redisStructures').then(async ({ setPostData }) => {
        const caption = typeof card.content === 'string' ? card.content.slice(0, 500) : undefined;
        await setPostData(env, card.id, {
          author_id: card.author_id ?? undefined,
          caption,
          media_url: typeof card.image_url === 'string' ? card.image_url : undefined,
          type: 'post',
          likes_count: String(card.likes_count ?? 0),
          comments_count: String(card.comments_count ?? 0),
          created_at: card.created_at,
        });
        if (!caption) return;
        const { classifyCheap } = await import('./classify3Levels');
        if (!classifyCheap({ caption }).needsAi) return;
        const { enqueueClassify } = await import('./classifyBatch');
        await enqueueClassify(env, card.id);
      }).catch(() => undefined);
    }
  }
  if (options?.deferWrites) void Promise.all(writes).catch(() => undefined);
  else await Promise.all(writes);
  return cards;
}

/** A card changed (edited, moderated, deleted): forget it everywhere this colo can reach. */
export async function invalidatePost(env: LeavesEnv, postId: string): Promise<void> {
  await cacheDelete(env, cacheKeys.feedPost(postId), 'feed_post');
}

// ── Background refresh (cron) ───────────────────────────────────────────────────────────────

type PoolFn = 'feed_ranker_settings' | 'feed_pool_posts' | 'feed_pool_stories' | 'feed_pool_shorts_viral';

interface PoolSpec {
  name: string;
  pool: FeedPool | null;
  key: string;
  ttl: number;
  fn: PoolFn;
  args: Record<string, unknown>;
  validate: (value: unknown) => boolean;
}

export interface PoolRefreshOutcome {
  refreshed: string[];
  failed: string[];
  /** The transport the refresh ran on. Shadow runs on postgrest and compares the edge beside it. */
  transport: Transport;
  /**
   * Shadow only: specs whose edge payload did not validate, or whose stable projection still
   * differed from PostgREST's on a second read of both transports. Must be 0 before stage 2.
   */
  shadowMismatches?: number;
  /**
   * Shadow only: specs whose first pair of reads differed and whose second pair agreed — the data
   * moved between two snapshots (a post approved, a story posted), not the transport. Expected
   * on a live platform, informative, never a gate.
   */
  shadowDrift?: number;
}

type PoolAnswer = { ok: true; value: unknown } | { ok: false };

/**
 * What the shadow comparison looks at. The two transports read the database on two connections,
 * tens of milliseconds apart, and a live platform changes between them: counters (`likes_count`,
 * `views_count`, `recent_views` …) move with every view and like, scores (`quality_score`,
 * `ranking_score`) with every rescore tick. Compared byte for byte, the two snapshots would differ
 * on most ticks with no transport bug anywhere, and stage 1's "0 mismatches" could never be met.
 * So each record keeps its identity and its stable fields — the id, the author, the timestamps,
 * the topics, the media paths — and loses the fields whose NAME says they move; the settings leaf
 * is compared whole. Key order needs no care: both sides parse the same canonical jsonb text.
 */
const SHADOW_VOLATILE_FIELD = /(?:_count|_score)$|^recent_views$/;

export function shadowProjection(value: unknown): string {
  if (!Array.isArray(value)) return JSON.stringify(value);
  return JSON.stringify(value.map((item) => (isRecord(item)
    ? Object.fromEntries(Object.entries(item).filter(([field]) => !SHADOW_VOLATILE_FIELD.test(field)))
    : item)));
}

/** AbortSignal.timeout fires a DOMException named TimeoutError; anything else thrown by fetch is the network. */
function isTimeout(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'TimeoutError';
}

/** One pool function over PostgREST, as service_role, with its metrics point. */
async function fetchPoolViaPostgrest(env: LeavesEnv, key: string, doFetch: typeof fetch, spec: PoolSpec): Promise<PoolAnswer> {
  const startedAt = Date.now();
  const record = (outcome: DbOutcome, code: string | null): void =>
    recordDbCall(env, { fn: spec.fn, transport: 'postgrest', outcome, code, ms: Date.now() - startedAt, units: 1 });
  let response: Response;
  try {
    // Pool RPCs are read-only — GET so `-all` can route to a Read Replica.
    const { url, init } = buildRpcRequest(
      env.SUPABASE_URL,
      spec.fn,
      spec.args,
      { apikey: key, Authorization: `Bearer ${key}` },
      true,
      15_000,
    );
    response = await doFetch(url, init);
  } catch (error) {
    record(isTimeout(error) ? 'timeout' : 'transient', null);
    return { ok: false };
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    record('http', String(response.status));
    return { ok: false };
  }
  try {
    const value: unknown = await response.json();
    record('ok', null);
    return { ok: true, value };
  } catch {
    record('statement', null);
    return { ok: false };
  }
}

/**
 * Rebuilds the shared pools from the database so that a request almost never has to. Runs
 * without a viewer — as service_role over PostgREST, or as himmih_edge over the edge connection
 * (worker/db/hyperdrive.ts) — and the four functions it calls are viewer-independent public
 * reads, which is what makes that safe. One call each per tick, the same validator and the
 * same cache write whichever transport answered.
 *
 * The transport is chosen here and only here (worker/db/transport.ts: EDGE_DB "on", path
 * "pools", the binding, the kill flag, the circuit) — no caller can force one past those gates.
 * In shadow mode (EDGE_DB "shadow") PostgREST stays the source of truth and the edge runs beside
 * it, under the same kill flag and circuit: its payload is never cached, only compared. The
 * comparison is of the stable projection (shadowProjection above), and a difference is read once
 * more on BOTH transports before it counts: if the second pair agrees the data moved between the
 * snapshots (`feed_pools_shadow_drift`); if it still differs — or the edge payload does not
 * validate, or the re-read fails — it is a mismatch (`feed_pools_shadow_mismatch`), logged by
 * spec name only. In "on" mode an edge failure or an invalid edge payload reports the spec as
 * failed and writes nothing: the cached copy keeps serving, the next tick (or the refresher's
 * next alarm) tries again, and a configuration error has opened the circuit by then.
 *
 * `only` restricts a run to the named pools: the FeedPoolRefresher Durable Object
 * (worker/feed/refresher.ts) rebuilds just the pool a database event touched, while the cron
 * rebuilds everything, settings included.
 */
export async function refreshFeedPools(env: LeavesEnv, doFetch: typeof fetch = fetch, only?: readonly FeedPool[]): Promise<PoolRefreshOutcome> {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const refreshed: string[] = [];
  const failed: string[] = [];
  // The key is the fallback's credential as much as PostgREST's: without it nothing runs.
  if (!key) return { refreshed, failed: ['no_service_role_key'], transport: 'postgrest' };
  const via: Transport = await edgeTransportFor(env, 'pools');
  const shadow = via === 'postgrest' && (await edgeShadowFor(env, 'pools'));
  let shadowMismatches = 0;
  let shadowDrift = 0;
  const specs: PoolSpec[] = [
    { name: 'feed_ranker_settings', pool: null, key: cacheKeys.feedRankerSettings(), ttl: TTL.FEED_RANKER_SETTINGS, fn: 'feed_ranker_settings', args: {}, validate: isRankerSettings },
    { name: 'feed_pool_posts', pool: 'posts', key: cacheKeys.feedPool('posts'), ttl: TTL.FEED_POOL, fn: 'feed_pool_posts', args: { p_limit: POOL_SIZES.posts }, validate: isPostPool },
    { name: 'feed_pool_stories', pool: 'stories', key: cacheKeys.feedPool('stories'), ttl: TTL.FEED_POOL, fn: 'feed_pool_stories', args: { p_limit: POOL_SIZES.stories }, validate: isStoryPool },
    { name: 'feed_pool_shorts_viral', pool: 'shorts_viral', key: cacheKeys.feedPool('shorts_viral'), ttl: TTL.FEED_POOL, fn: 'feed_pool_shorts_viral', args: { p_limit: POOL_SIZES.shorts_viral }, validate: isShortPool },
  ];
  const chosen = only ? specs.filter((spec) => spec.pool !== null && only.includes(spec.pool)) : specs;
  // Payload-free: the path, the kind and the code; the spec's name and why it counted.
  const logEdgeFailure = (answer: { kind: string; code: string | null }): void =>
    console.log(JSON.stringify({ msg: 'edge_db_failure', path: 'pools', kind: answer.kind, code: answer.code }));
  const mismatch = (spec: PoolSpec, reason: 'invalid' | 'reread_failed' | 'persistent'): void => {
    shadowMismatches += 1;
    console.log(JSON.stringify({ msg: 'feed_pools_shadow_mismatch', spec: spec.name, reason }));
  };

  /** Both transports at once, as the shadow comparison needs them; the edge answer is always noted. */
  const readBoth = async (spec: PoolSpec): Promise<[PoolAnswer, EdgeAnswer]> => {
    const [primary, beside] = await Promise.all([fetchPoolViaPostgrest(env, key, doFetch, spec), edgeDbCall(env, spec.fn, spec.args, { units: 1 })]);
    await noteEdgeAnswer(env, beside);
    return [primary, beside];
  };

  await Promise.all(chosen.map(async (spec) => {
    try {
      if (via === 'edge') {
        const answer = await edgeDbCall(env, spec.fn, spec.args, { units: 1 });
        await noteEdgeAnswer(env, answer);
        if (!answer.ok) { logEdgeFailure(answer); failed.push(spec.name); return; }
        if (!spec.validate(answer.data)) { failed.push(spec.name); return; }
        await cacheSet(env, spec.key, answer.data, spec.ttl, spec.name);
        rememberIsolateShared(spec.key, answer.data);
        refreshed.push(spec.name);
        return;
      }
      const [primary, beside]: [PoolAnswer, EdgeAnswer | null] = shadow
        ? await readBoth(spec)
        : [await fetchPoolViaPostgrest(env, key, doFetch, spec), null];
      if (!primary.ok || !spec.validate(primary.value)) { failed.push(spec.name); return; }
      await cacheSet(env, spec.key, primary.value, spec.ttl, spec.name);
      rememberIsolateShared(spec.key, primary.value);
      refreshed.push(spec.name);
      if (beside === null) return;
      if (!beside.ok) { logEdgeFailure(beside); return; }
      if (!spec.validate(beside.data)) { mismatch(spec, 'invalid'); return; }
      if (shadowProjection(beside.data) === shadowProjection(primary.value)) return;
      // The two snapshots differ. One more pair tells drift from a transport bug: a second
      // agreeing pair means the data moved between the first two reads; a second disagreeing
      // pair — two data changes landing in both windows is not something a live site produces,
      // a transport bug reproduces — is a mismatch. A failed re-read decides nothing and is
      // counted as a mismatch rather than hidden.
      const [again, besideAgain] = await readBoth(spec);
      if (!again.ok || !spec.validate(again.value) || !besideAgain.ok || !spec.validate(besideAgain.data)) {
        if (!besideAgain.ok) logEdgeFailure(besideAgain);
        mismatch(spec, 'reread_failed');
        return;
      }
      if (shadowProjection(besideAgain.data) === shadowProjection(again.value)) {
        shadowDrift += 1;
        console.log(JSON.stringify({ msg: 'feed_pools_shadow_drift', spec: spec.name }));
        return;
      }
      mismatch(spec, 'persistent');
    } catch {
      failed.push(spec.name);
    }
  }));
  return { refreshed, failed, transport: via, ...(shadow ? { shadowMismatches, shadowDrift } : {}) };
}
