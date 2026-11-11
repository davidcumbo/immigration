/**
 * Algolia Free monthly search counter (Worker CACHE_KV).
 * Blocks new Algolia attempts at 70% of 10_000 (see algoliaQuotaBlocksSearch).
 * Never stores query text — only YYYY-MM UTC counts.
 */

import {
  ALGOLIA_FREE_MONTHLY_SEARCH_LIMIT,
  type AlgoliaQuotaState,
} from './types';

export const ALGOLIA_QUOTA_KV_PREFIX = 'himmi:v1:algolia:quota:';

export interface QuotaKv {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

function monthKeyUtc(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function algoliaQuotaKvKey(monthKey = monthKeyUtc()): string {
  return `${ALGOLIA_QUOTA_KV_PREFIX}${monthKey}`;
}

export async function readAlgoliaQuota(kv: QuotaKv | undefined | null, nowMs = Date.now()): Promise<AlgoliaQuotaState> {
  const monthKey = monthKeyUtc(nowMs);
  if (!kv) {
    return { monthKey, searchesUsed: 0, recordsIndexed: 0 };
  }
  try {
    const raw = await kv.get(algoliaQuotaKvKey(monthKey));
    if (!raw) return { monthKey, searchesUsed: 0, recordsIndexed: 0 };
    const parsed = JSON.parse(raw) as { searchesUsed?: unknown; recordsIndexed?: unknown };
    const searchesUsed = Number(parsed.searchesUsed);
    const recordsIndexed = Number(parsed.recordsIndexed);
    return {
      monthKey,
      searchesUsed: Number.isFinite(searchesUsed) && searchesUsed >= 0 ? Math.floor(searchesUsed) : 0,
      recordsIndexed: Number.isFinite(recordsIndexed) && recordsIndexed >= 0 ? Math.floor(recordsIndexed) : 0,
    };
  } catch {
    return { monthKey, searchesUsed: 0, recordsIndexed: 0 };
  }
}

/** Best-effort increment after a successful Algolia round-trip (not on timeout/error before send). */
export async function bumpAlgoliaSearchCount(
  kv: QuotaKv | undefined | null,
  by = 1,
  nowMs = Date.now(),
): Promise<AlgoliaQuotaState> {
  const current = await readAlgoliaQuota(kv, nowMs);
  if (!kv) return current;
  const next: AlgoliaQuotaState = {
    monthKey: current.monthKey,
    searchesUsed: current.searchesUsed + Math.max(0, Math.floor(by)),
    recordsIndexed: current.recordsIndexed,
  };
  // ~40 days — covers the calendar month plus a little skew.
  await kv.put(algoliaQuotaKvKey(next.monthKey), JSON.stringify(next), { expirationTtl: 40 * 24 * 3600 });
  return next;
}

export function algoliaQuotaNearLimit(state: AlgoliaQuotaState): boolean {
  return state.searchesUsed >= Math.floor(ALGOLIA_FREE_MONTHLY_SEARCH_LIMIT * 0.7);
}
