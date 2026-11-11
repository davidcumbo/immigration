/**
 * Edge cache for Algolia public search pages (CACHE_KV).
 *
 * Only for the Algolia accelerator path: public types, no auth-scoped fields.
 * Personalized Postgres FTS pages must never be stored here.
 */

import type { RankedResult } from '../ranking';
import type { ProviderSearchInput } from './types';

export const ALGOLIA_RESULT_CACHE_PREFIX = 'himmi:v1:search:algolia:';
/** Short TTL — Free quota + freshness; not a durable index. */
export const ALGOLIA_RESULT_CACHE_TTL_SECONDS = 60;

export interface SearchResultKv {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

export function algoliaResultCacheKey(input: ProviderSearchInput): string {
  const types = [...(input.params.types ?? [])].sort().join(',');
  const parts = [
    input.params.q.trim().toLowerCase(),
    types,
    input.params.country ?? '',
    input.params.city ?? '',
    input.params.category ?? '',
    String(input.params.limit),
    String(input.params.offset),
  ];
  return `${ALGOLIA_RESULT_CACHE_PREFIX}${parts.join('|')}`;
}

interface CachedPage {
  readonly results: RankedResult[];
  readonly nextCursor: string | null;
}

export async function readAlgoliaResultCache(
  kv: SearchResultKv | undefined,
  input: ProviderSearchInput,
): Promise<CachedPage | null> {
  if (!kv) return null;
  try {
    const raw = await kv.get(algoliaResultCacheKey(input));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedPage;
    if (!Array.isArray(parsed?.results)) return null;
    return {
      results: parsed.results,
      nextCursor: parsed.nextCursor ?? null,
    };
  } catch {
    return null;
  }
}

export async function writeAlgoliaResultCache(
  kv: SearchResultKv | undefined,
  input: ProviderSearchInput,
  page: CachedPage,
): Promise<void> {
  if (!kv) return;
  try {
    await kv.put(
      algoliaResultCacheKey(input),
      JSON.stringify({ results: page.results, nextCursor: page.nextCursor ?? null }),
      { expirationTtl: ALGOLIA_RESULT_CACHE_TTL_SECONDS },
    );
  } catch {
    // Cache is best-effort; never fail the search.
  }
}
