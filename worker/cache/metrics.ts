/**
 * Cache observability.
 *
 * Counters are per-isolate and in-memory. That is deliberate: pushing metrics to Redis
 * would spend the very command budget the cache exists to protect, and a metric is not
 * authoritative data. Cloudflare Workers observability is already enabled
 * (wrangler.worker.jsonc -> "observability"), so one structured log line per request that
 * touched the cache is enough to compute a hit ratio from the logs.
 *
 * NEVER pass a cached payload, a token, a JWT, PII or financial data into this module.
 * Only the resource name (a compile-time constant) and outcome counters travel here.
 */

export type CacheEvent =
  | 'cache_hit'
  | 'cache_miss'
  | 'cache_error'
  | 'cache_write'
  | 'cache_invalidation'
  | 'postgres_fallback'
  | 'circuit_open';

export interface CacheMetricsSnapshot {
  resource: string;
  cache_hit: number;
  cache_miss: number;
  cache_error: number;
  cache_write: number;
  cache_invalidation: number;
  postgres_fallback: number;
  circuit_open: number;
  /** Total observed Redis round-trip time in ms across this isolate's lifetime. */
  redis_latency_ms_total: number;
  redis_calls: number;
  /** Same, for the Workers KV tier — the two are kept apart so they stay comparable. */
  kv_latency_ms_total: number;
  kv_calls: number;
}

function emptySnapshot(resource: string): CacheMetricsSnapshot {
  return {
    resource,
    cache_hit: 0,
    cache_miss: 0,
    cache_error: 0,
    cache_write: 0,
    cache_invalidation: 0,
    postgres_fallback: 0,
    circuit_open: 0,
    redis_latency_ms_total: 0,
    redis_calls: 0,
    kv_latency_ms_total: 0,
    kv_calls: 0,
  };
}

const counters = new Map<string, CacheMetricsSnapshot>();

function slot(resource: string): CacheMetricsSnapshot {
  let entry = counters.get(resource);
  if (!entry) {
    entry = emptySnapshot(resource);
    counters.set(resource, entry);
  }
  return entry;
}

export function recordCacheEvent(resource: string, event: CacheEvent): void {
  slot(resource)[event] += 1;
}

export function recordRedisLatency(resource: string, ms: number): void {
  const entry = slot(resource);
  entry.redis_latency_ms_total += Math.max(0, Math.round(ms));
  entry.redis_calls += 1;
}

export function recordKvLatency(resource: string, ms: number): void {
  const entry = slot(resource);
  entry.kv_latency_ms_total += Math.max(0, Math.round(ms));
  entry.kv_calls += 1;
}

export function readMetrics(resource: string): CacheMetricsSnapshot {
  return { ...slot(resource) };
}

/** Test-only reset so counters do not leak between cases. */
export function resetMetrics(): void {
  counters.clear();
}

/**
 * One structured line per cached read. `console.log` in a Worker with observability
 * enabled lands in the Cloudflare logs, where hit ratio is
 * `cache_hit / (cache_hit + cache_miss)` aggregated over the sampled window.
 */
export function logCacheOutcome(
  resource: string,
  outcome: 'hit' | 'stale' | 'miss' | 'error' | 'bypass',
  latencyMs: number,
  tier: 'kv' | 'redis' | 'none' = 'none',
): void {
  console.log(
    JSON.stringify({
      msg: 'cache',
      resource,
      outcome,
      tier,
      // Total time inside the cache layer for this read, not one tier's round trip. Named
      // plainly because the old field name, `redis_latency_ms`, described a number that was
      // not always a Redis round trip — see the tier-order note in cache.ts.
      latency_ms: Math.max(0, Math.round(latencyMs)),
    }),
  );
}
