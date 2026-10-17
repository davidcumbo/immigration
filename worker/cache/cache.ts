/**
 * The typed cache abstraction application code actually calls.
 *
 * Business logic never touches `redisCall` or the Redis client — it calls `cacheGetOrSet`
 * with a loader and a validator and gets a correct answer whether or not Redis is healthy.
 *
 * CACHE-ASIDE contract, in the order it executes:
 *
 *   1. deterministic key (built in keys.ts)
 *   2. GET from the active tier (see TIER ORDER below)
 *   3. HIT  -> validate the payload -> return it
 *   4. MISS -> load from Postgres (taking a short lock first, on the Redis tier only)
 *   5. validate the loaded result
 *   6. SET with a jittered TTL
 *   7. return
 *
 * And the rule that matters most: if step 6 fails, step 7 still happens. A cache write
 * failure must never turn a successful database read into a user-facing error. The same
 * applies to steps 2 and 4 — every cache interaction here is best-effort, and the loader's
 * result is authoritative in all cases.
 *
 * TIER ORDER — WORKERS KV FIRST, UPSTASH REDIS ONLY WHEN KV IS UNAVAILABLE
 * ------------------------------------------------------------------------
 * This used to be the other way round (Redis first, KV only as a fallback when Redis
 * failed). That was wrong, and production measurement is what proved it — `wrangler tail`
 * against the live Worker, 2026-09-01:
 *
 *   /api/feed/page    200 OK  wallTime 5986ms  redis_latency_ms 4537 (miss)
 *   /api/home/sidebar 200 OK  wallTime 5967ms  redis_latency_ms 4509 (miss)
 *
 *   Probes forcing a genuine miss per request: 1256, 689, 488, 384, 548, 408 ms per GET.
 *
 * Upstash over its REST transport answers in ~400-700 ms warm and over a second cold, from
 * a Worker that is trying to save a ~200-600 ms Postgres read. Worse, a cache-aside MISS
 * used to pay three of those in series (GET + lock SET + value SET), all before responding.
 * The cache was costing more than the database it fronted.
 *
 * Workers KV is edge-local: the read is served from the colo the request already landed in.
 * So KV is now the tier, and Redis is what runs when KV is not bound (local `wrangler dev`,
 * or KV disabled by kill switch). When KV is active, Redis is not read, not written and not
 * locked against — one tier, one round trip, no cross-ocean hop on the hot path.
 *
 * The stampede lock is Redis-only because KV has no atomic set-if-absent. On the KV tier a
 * key expiring under concurrent load can let a few callers through to Postgres at once. That
 * is the deliberate trade: a rare, bounded handful of duplicate reads costs far less than
 * ~500 ms added to every single request to prevent them.
 *
 * NOTE ON THE REDIS TIMEOUT: `redisCall` races the operation against a `setTimeout`. The
 * 4537 ms measurement above happened *despite* that 1 s ceiling, because a Workers isolate
 * suspended awaiting I/O does not reliably fire a pending timer. Do not trust that ceiling
 * as a latency guarantee — which is the other reason Redis no longer sits on the hot path.
 */

import { cacheKeys } from './keys';
import { logCacheOutcome, recordCacheEvent, recordKvLatency, recordRedisLatency } from './metrics';
import { cacheIsEnabled, kvCacheIsEnabled, redisCall, type RedisEnv } from './redis';
import { TTL, withJitter } from './ttl';

/**
 * How long a caller that lost the stampede lock waits before re-reading, hoping the winner
 * has published. One short beat only — never a retry loop.
 */
const STAMPEDE_REREAD_DELAY_MS = 60;
const KV_EDGE_CACHE_TTL_SECONDS = 30;
const KV_MIN_EXPIRATION_TTL_SECONDS = 60;

interface KvEnvelope {
  value: unknown;
  expiresAt: number;
}

function isKvEnvelope(value: unknown): value is KvEnvelope {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<KvEnvelope>;
  return 'value' in candidate
    && typeof candidate.expiresAt === 'number'
    && Number.isFinite(candidate.expiresAt);
}

async function kvGet(env: RedisEnv, key: string, resource?: string): Promise<unknown | null> {
  if (!kvCacheIsEnabled(env)) return null;
  const startedAt = Date.now();
  try {
    const envelope = await env.CACHE_KV!.get<KvEnvelope>(key, {
      type: 'json',
      cacheTtl: KV_EDGE_CACHE_TTL_SECONDS,
    });
    // Recorded on the same metric as Redis so the two tiers are directly comparable in the
    // logs. Measuring this is not optional: the tier order above was chosen from numbers,
    // and it stays honest only if the numbers keep being collected.
    if (resource) recordKvLatency(resource, Date.now() - startedAt);
    if (!isKvEnvelope(envelope)) {
      if (envelope !== null) void env.CACHE_KV!.delete(key);
      return null;
    }
    if (envelope.expiresAt <= Date.now()) {
      void env.CACHE_KV!.delete(key);
      return null;
    }
    return envelope.value;
  } catch {
    return null;
  }
}

async function kvSet(env: RedisEnv, key: string, value: unknown, ttlSeconds: number): Promise<boolean> {
  if (!kvCacheIsEnabled(env)) return false;
  try {
    await env.CACHE_KV!.put(key, JSON.stringify({
      value,
      expiresAt: Date.now() + ttlSeconds * 1_000,
    } satisfies KvEnvelope), {
      expirationTtl: Math.max(KV_MIN_EXPIRATION_TTL_SECONDS, ttlSeconds),
    });
    return true;
  } catch {
    return false;
  }
}

async function kvDelete(env: RedisEnv, key: string): Promise<boolean> {
  if (!kvCacheIsEnabled(env)) return false;
  try {
    await env.CACHE_KV!.delete(key);
    return true;
  } catch {
    return false;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Rejects a cached payload that is not what this version of the code expects.
 *
 * Every cached resource must supply one. It is the defense against a payload written by an
 * older deploy, a truncated write, or anything else that would otherwise be handed to the
 * UI as if it were a fresh database read. A failed validation is treated as a miss AND the
 * poisoned key is dropped, so the bad value cannot be re-served for the rest of its TTL.
 */
export type CacheValidator<T> = (value: unknown) => value is T;

export async function cacheGet<T>(
  env: RedisEnv,
  key: string,
  validate: CacheValidator<T>,
  resource: string,
): Promise<T | null> {
  if (!cacheIsEnabled(env)) return null;

  // KV first — and, when KV is bound, ONLY KV. Reading Redis on a KV miss would put the
  // ~500ms cross-region hop back on exactly the path this ordering exists to keep off it.
  if (kvCacheIsEnabled(env)) {
    const kvValue = await kvGet(env, key, resource);
    if (kvValue === null || kvValue === undefined) return null;
    if (!validate(kvValue)) {
      recordCacheEvent(resource, 'cache_error');
      void kvDelete(env, key);
      return null;
    }
    return kvValue;
  }

  const result = await redisCall(env, (redis) => redis.get<unknown>(key));
  if (result.latencyMs > 0) recordRedisLatency(resource, result.latencyMs);

  if (!result.ok) {
    if (!result.skipped) recordCacheEvent(resource, 'cache_error');
    else recordCacheEvent(resource, 'circuit_open');
    return null;
  }
  if (result.value !== null && result.value !== undefined && validate(result.value)) {
    return result.value;
  }
  if (result.value !== null && result.value !== undefined) {
    // Poisoned or stale-shaped payload: drop it rather than let it be re-served.
    recordCacheEvent(resource, 'cache_error');
    void cacheDelete(env, key, resource);
  }
  return null;
}

export async function cacheSet<T>(
  env: RedisEnv,
  key: string,
  value: T,
  ttlSeconds: number,
  resource: string,
): Promise<boolean> {
  if (!cacheIsEnabled(env)) return false;

  const ttl = withJitter(ttlSeconds);

  // Mirrors the read path: when KV is the tier, it is the only thing written. Dual-writing
  // to a tier that is never read would spend ~500ms of the caller's time (this is awaited,
  // on the response path) and Upstash quota, to populate a copy nothing consults.
  if (kvCacheIsEnabled(env)) {
    const kvWritten = await kvSet(env, key, value, ttl);
    recordCacheEvent(resource, kvWritten ? 'cache_write' : 'cache_error');
    return kvWritten;
  }

  const result = await redisCall(env, (redis) => redis.set(key, value as unknown, { ex: ttl }));
  if (result.latencyMs > 0) recordRedisLatency(resource, result.latencyMs);
  if (result.ok) recordCacheEvent(resource, 'cache_write');
  else if (!result.skipped) recordCacheEvent(resource, 'cache_error');
  return result.ok;
}

export async function cacheDelete(env: RedisEnv, key: string, resource: string): Promise<boolean> {
  if (!cacheIsEnabled(env)) return false;
  const [result, kvDeleted] = await Promise.all([
    redisCall(env, (redis) => redis.del(key)),
    kvDelete(env, key),
  ]);
  if (result.ok || kvDeleted) recordCacheEvent(resource, 'cache_invalidation');
  return result.ok || kvDeleted;
}

/**
 * Explicit invalidation for mutable cached resources.
 *
 * Call this ONLY after the Postgres mutation has already succeeded. Invalidating first (or
 * on a failed mutation) creates cache state describing a write that never happened, which
 * is worse than a stale read: the next reader repopulates from a database that disagrees
 * with what the user was just told.
 */
export async function cacheInvalidate(
  env: RedisEnv,
  keys: string[],
  resource: string,
): Promise<void> {
  if (!cacheIsEnabled(env) || keys.length === 0) return;
  // One pipelined round trip rather than one per key — the free tier bills commands, and a
  // multi-key invalidation is the common case.
  await Promise.all([
    redisCall(env, (redis) => redis.del(...keys)),
    ...keys.map((key) => kvDelete(env, key)),
  ]);
  recordCacheEvent(resource, 'cache_invalidation');
}

/**
 * cacheInvalidate, for entries whose staleness matters, reporting which keys are NOT confirmed
 * gone from the tier that serves reads (KV when bound, Redis otherwise) so the caller can retry
 * exactly those. Workers KV refuses a second write to the same key within about a second, and a
 * burst of change events for one person (a chat) can hit that; cacheInvalidate would hide it.
 * Same command cost as cacheInvalidate: one pipelined Redis DEL, one KV delete per key. Never throws.
 */
export async function cacheInvalidateChecked(
  env: RedisEnv,
  keys: string[],
  resource: string,
): Promise<string[]> {
  if (!cacheIsEnabled(env) || keys.length === 0) return [];
  const kvServes = kvCacheIsEnabled(env);
  const [redisResult, kvResults] = await Promise.all([
    redisCall(env, (redis) => redis.del(...keys)),
    Promise.all(keys.map((key) => kvDelete(env, key))),
  ]);
  const failed = kvServes
    ? keys.filter((_key, index) => !kvResults[index])
    : (redisResult.ok ? [] : [...keys]);
  recordCacheEvent(resource, failed.length === 0 ? 'cache_invalidation' : 'cache_error');
  return failed;
}

/**
 * Non-authoritative counter. Safe for rate-limit windows and derived metrics ONLY.
 *
 * Never use this for anything a business decision depends on — credits, balances, quotas
 * that gate spend. Those live in Postgres (or, for spend control in this Worker, in the
 * RateLimiter Durable Object, which is strongly consistent). Redis losing this counter must
 * be survivable by definition.
 */
export async function cacheIncrement(
  env: RedisEnv,
  key: string,
  ttlSeconds: number,
  resource: string,
): Promise<number | null> {
  if (!cacheIsEnabled(env)) return null;
  const result = await redisCall(env, async (redis) => {
    const pipeline = redis.pipeline();
    pipeline.incr(key);
    pipeline.expire(key, ttlSeconds, 'NX');
    const [count] = (await pipeline.exec()) as [number, unknown];
    return count;
  });
  return result.ok ? (result.value as number) : null;
}

export interface GetOrSetOptions<T> {
  key: string;
  ttlSeconds: number;
  /** Stable, human-readable name for metrics. A constant — never interpolated with an id. */
  resource: string;
  /** Authoritative read. Its result always wins over anything the cache says. */
  load: () => Promise<T>;
  validate: CacheValidator<T>;
  /**
   * Optional per-value TTL, overriding `ttlSeconds` for the payload actually loaded.
   *
   * Exists for negative caching: "this id is not public" is worth holding for seconds so a
   * crawler enumerating dead ids cannot hammer Postgres, but must not be held for the same
   * duration as a real hit, or a newly published row stays invisible. Keeping the decision
   * here rather than at the call site means the negative TTL is still declared in ttl.ts.
   */
  ttlForValue?: (value: T) => number;
  /**
   * Optional: takes out of a value what must never be served from this entry, whether it came
   * from the cache or from `load`. Returns the very same value when there is nothing to take out.
   * A cached value it changes is served changed AND stored again in its place, so a copy an older
   * deploy wrote is neither served nor kept for the rest of its TTL; a loaded value is stored
   * only as it returns it.
   */
  strip?: (value: T) => T;
  /**
   * Optional stale-while-revalidate, for an entry that is read rarely (a few times a day): how
   * many seconds past its freshness (`ttlSeconds` / `ttlForValue`) a value may still be served
   * while a refresh replaces it in the background. 0 for a value that must never be served stale
   * (a negative entry). Needs `background`. The entry is then stored as { v, f } — the value and
   * the moment it stops being fresh — and kept for its TTL plus this window.
   */
  staleSeconds?: (value: T) => number;
  /**
   * ctx.waitUntil. With `staleSeconds`, it runs the refresh of a stale entry and the cache write
   * after a miss, so neither holds the response.
   */
  background?: (work: Promise<unknown>) => void;
}

interface FreshnessEnvelope<T> {
  v: T;
  /** Fresh until, epoch ms. */
  f: number;
}

/** Keys being refreshed in the background by this isolate: one refresh per key at a time. */
const refreshing = new Set<string>();

async function staleWhileRevalidate<T>(
  env: RedisEnv,
  options: GetOrSetOptions<T> & { staleSeconds: (value: T) => number; background: (work: Promise<unknown>) => void },
): Promise<T> {
  const { key, ttlSeconds, resource, load, validate, ttlForValue, staleSeconds, background } = options;
  const strip = options.strip ?? ((value: T) => value);
  const startedAt = Date.now();
  const tier = kvCacheIsEnabled(env) ? 'kv' : 'redis';
  const ttlOf = (value: T) => (ttlForValue ? ttlForValue(value) : ttlSeconds);
  const isEnvelope = (value: unknown): value is FreshnessEnvelope<T> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
    && typeof (value as { f?: unknown }).f === 'number' && validate((value as { v?: unknown }).v);
  const store = (value: T) => {
    const ttl = ttlOf(value);
    const envelope: FreshnessEnvelope<T> = { v: value, f: Date.now() + ttl * 1000 };
    return cacheSet(env, key, envelope, ttl + Math.max(0, staleSeconds(value)), resource);
  };
  const loadAndStore = async () => {
    const fresh = strip(await load());
    if (validate(fresh)) background(store(fresh));
    return fresh;
  };

  const cached = await cacheGet(env, key, isEnvelope, resource);
  const now = Date.now();
  if (cached !== null && now < cached.f) {
    recordCacheEvent(resource, 'cache_hit');
    logCacheOutcome(resource, 'hit', now - startedAt, tier);
    return strip(cached.v);
  }
  // Past its freshness but inside its own stale window (the store's TTL bounds it too, this is
  // the check that does not depend on it): served now, replaced after the response. A refresh
  // that fails leaves the stale copy in place until its window ends.
  if (cached !== null && now < cached.f + Math.max(0, staleSeconds(cached.v)) * 1000) {
    recordCacheEvent(resource, 'cache_hit');
    logCacheOutcome(resource, 'stale', now - startedAt, tier);
    if (!refreshing.has(key)) {
      refreshing.add(key);
      background(loadAndStore().catch(() => undefined).finally(() => refreshing.delete(key)));
    }
    return strip(cached.v);
  }

  recordCacheEvent(resource, 'cache_miss');
  recordCacheEvent(resource, 'postgres_fallback');
  const fresh = await loadAndStore();
  logCacheOutcome(resource, 'miss', Date.now() - startedAt, tier);
  return fresh;
}

/**
 * Cache-aside read with stampede protection.
 *
 * Command cost, which matters on the Upstash free tier:
 *   hit                  1 command  (GET)
 *   miss, lock winner    3 commands (GET + SET NX lock + SET value)
 *   miss, lock loser     2 commands (GET + SET NX lock) + 1 re-read
 * There is deliberately no EXISTS-before-GET anywhere — GET alone distinguishes hit from
 * miss, and the extra round trip would double the read cost for nothing.
 */
export async function cacheGetOrSet<T>(
  env: RedisEnv,
  options: GetOrSetOptions<T>,
): Promise<T> {
  const { key, ttlSeconds, resource, load, validate, ttlForValue } = options;
  const strip = options.strip ?? ((value: T) => value);
  const startedAt = Date.now();
  const ttlOf = (value: T) => (ttlForValue ? ttlForValue(value) : ttlSeconds);
  // A hit, served as `strip` leaves it; a copy it changed replaces the one in the cache.
  const served = async (cached: T): Promise<T> => {
    const value = strip(cached);
    if (value !== cached) await cacheSet(env, key, value, ttlOf(value), resource);
    return value;
  };

  if (!cacheIsEnabled(env)) {
    recordCacheEvent(resource, 'postgres_fallback');
    logCacheOutcome(resource, 'bypass', 0);
    return strip(await load());
  }

  const { staleSeconds, background } = options;
  if (staleSeconds && background) {
    return staleWhileRevalidate(env, { ...options, staleSeconds, background });
  }

  const tier = kvCacheIsEnabled(env) ? 'kv' : 'redis';

  const cached = await cacheGet(env, key, validate, resource);
  if (cached !== null) {
    recordCacheEvent(resource, 'cache_hit');
    logCacheOutcome(resource, 'hit', Date.now() - startedAt, tier);
    return served(cached);
  }

  recordCacheEvent(resource, 'cache_miss');

  // Anti-stampede, REDIS TIER ONLY: the first caller to set the lock key refreshes; everyone
  // else gets one short re-read before falling through. The lock is never deleted — it is
  // left to expire on its own short TTL. That costs one fewer command per refresh and, more
  // importantly, makes an abandoned lock impossible: there is no path where a killed isolate
  // leaves a lock behind that outlives TTL.STAMPEDE_LOCK.
  //
  // Skipped entirely on the KV tier: KV has no atomic set-if-absent to build a lock on, and
  // reaching for Redis just for the lock would reintroduce the cross-region round trip on
  // every miss. See the trade-off recorded in the module header.
  if (tier === 'redis') {
    const lock = await redisCall(env, (redis) =>
      redis.set(cacheKeys.lock(key), 1, { nx: true, ex: TTL.STAMPEDE_LOCK }),
    );
    const holdsLock = lock.ok && lock.value !== null;

    if (!holdsLock && lock.ok) {
      await sleep(STAMPEDE_REREAD_DELAY_MS);
      const republished = await cacheGet(env, key, validate, resource);
      if (republished !== null) {
        recordCacheEvent(resource, 'cache_hit');
        logCacheOutcome(resource, 'hit', Date.now() - startedAt, tier);
        return served(republished);
      }
    }
  }

  // Authoritative read. If this throws, the error propagates — a Postgres failure is a real
  // failure and must not be masked by the cache layer.
  recordCacheEvent(resource, 'postgres_fallback');
  const fresh = strip(await load());

  // Only publish a payload this deploy would itself accept back.
  if (validate(fresh)) {
    // Awaited, but its failure is ignored on purpose: `cacheSet` already resolves false
    // rather than throwing, so a write failure cannot turn this successful read into an error.
    await cacheSet(env, key, fresh, ttlOf(fresh), resource);
  }

  logCacheOutcome(resource, 'miss', Date.now() - startedAt, tier);
  return fresh;
}
