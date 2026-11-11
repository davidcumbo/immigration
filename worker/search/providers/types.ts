/**
 * Search provider contract (hybrid MVP).
 *
 * Postgres FTS is the source of truth. Algolia Free is an optional accelerator for a
 * capped public subset only. Private / RAG / cases never go through Algolia.
 */

import type { SearchEntityType } from '../registry';
import type { SearchRequestParams } from '../api';
import type { RankedResult } from '../ranking';
import type { QueryPlan } from '../planner';

/** Wire + telemetry: which store answered the page. */
export type SearchSource = 'algolia' | 'supabase_fts' | 'hybrid' | 'cache';

export type SearchFallbackReason =
  | 'algolia_disabled'
  | 'algolia_quota'
  | 'algolia_timeout'
  | 'algolia_error'
  | 'private_or_non_public_types'
  | 'empty_algolia'
  | null;

/** Entity types allowed into Algolia indexes (public surface only). */
export const ALGOLIA_PUBLIC_TYPES = Object.freeze([
  'post',
  'profile',
  'event',
  'country',
] as const satisfies readonly SearchEntityType[]);

export type AlgoliaPublicType = (typeof ALGOLIA_PUBLIC_TYPES)[number];

export function isAlgoliaPublicType(value: string): value is AlgoliaPublicType {
  return (ALGOLIA_PUBLIC_TYPES as readonly string[]).includes(value);
}

/**
 * users_public sync allowlist (owner confirmation 2026-11-11):
 * - exclude load-ramp-%@himmih.internal
 * - status active, not banned
 * - ordered by engagement then recency
 * - hard cap 20_000 (Algolia Free record budget)
 */
export const ALGOLIA_USERS_PUBLIC_CAP = 20_000;
export const ALGOLIA_FREE_MONTHLY_SEARCH_LIMIT = 10_000;
export const ALGOLIA_QUOTA_ALERT_RATIO = 0.7;
export const ALGOLIA_TIMEOUT_MS = 800;

export interface ProviderSearchInput {
  readonly params: SearchRequestParams;
  readonly plan: QueryPlan;
}

export interface ProviderSearchPage {
  readonly results: RankedResult[];
  readonly nextCursor: string | null;
  readonly source: SearchSource;
  readonly fallbackReason: SearchFallbackReason;
  readonly tookMs: number;
  /** Optional: Algolia hits before hydration/mapping. */
  readonly rawHitCount?: number;
}

export interface SearchProvider {
  readonly id: SearchSource;
  /** False when keys/quota/feature flag say this provider must not be tried. */
  available(input: ProviderSearchInput): boolean;
  search(input: ProviderSearchInput): Promise<ProviderSearchPage>;
}

export interface AlgoliaQuotaState {
  readonly monthKey: string; // YYYY-MM UTC
  readonly searchesUsed: number;
  readonly recordsIndexed: number;
}

export function algoliaQuotaBlocksSearch(state: AlgoliaQuotaState, limit = ALGOLIA_FREE_MONTHLY_SEARCH_LIMIT): boolean {
  return state.searchesUsed >= Math.floor(limit * ALGOLIA_QUOTA_ALERT_RATIO);
}

/** Public-only request: every requested type is Algolia-eligible (or types omitted = mixed → false). */
export function requestIsAlgoliaPublicOnly(types: SearchEntityType[] | undefined): boolean {
  if (!types || types.length === 0) return false;
  return types.every(isAlgoliaPublicType);
}
