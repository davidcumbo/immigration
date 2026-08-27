/**
 * Cache key convention.
 *
 * Every key is built here. Nothing else in the Worker is allowed to concatenate a key by
 * hand, because two rules have to hold for every key in the namespace and they are only
 * checkable if key construction lives in one file:
 *
 *   1. VERSIONED. Bumping NAMESPACE_VERSION orphans every old key at once, which is the
 *      rollback path when a cached payload's shape changes. Orphans expire on their own
 *      TTL, so no flush is required and no deploy has to coordinate with Redis.
 *
 *   2. NO SECRETS, NO PII. Keys travel in Upstash request URLs, dashboards and any future
 *      log line. Never build a key from a JWT, access/refresh token, password, email,
 *      payment credential, private message id or document id. Opaque server-side uuids
 *      (a user id, a business id) are the only identifiers permitted, and only where the
 *      cached value is genuinely scoped to that id.
 */

const NAMESPACE = 'himmi';
const NAMESPACE_VERSION = 'v1';

function key(...parts: string[]): string {
  return [NAMESPACE, NAMESPACE_VERSION, ...parts].join(':');
}

export const cacheKeys = {
  /**
   * Geography reference data (continents + countries).
   *
   * GLOBAL, and provably safe as global: the RLS policy on both tables is
   * `TO authenticated USING (auth.role() = 'authenticated')` — no per-user predicate — so
   * every authenticated caller receives a byte-identical result. The Worker still verifies
   * the caller holds a valid session before serving this from cache; the cache decides
   * *what* the answer is, never *whether* the caller may have it.
   */
  referenceGeo: (): string => key('reference', 'geo'),

  /** Anti-stampede lock companion for any key. Never holds a value, only presence. */
  lock: (forKey: string): string => `${forKey}:lock`,
} as const;

/** Exported for tests and for the invalidation helpers. */
export const CACHE_NAMESPACE_PREFIX = `${NAMESPACE}:${NAMESPACE_VERSION}:`;
