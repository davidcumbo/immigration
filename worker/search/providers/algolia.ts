/**
 * Algolia Free adapter — public content only, Worker-side only.
 *
 * MVP: when ALGOLIA_APP_ID / ALGOLIA_ADMIN_KEY / ALGOLIA_SEARCH_KEY are unset, or
 * ALGOLIA_ENABLED !== "on", available() is false and the orchestrator never calls search().
 * Admin key must never reach the browser; this module runs only in the Worker.
 */

import type { RankedResult } from '../ranking';
import { algoliaMultiSearch } from './algoliaClient';
import { readAlgoliaResultCache, writeAlgoliaResultCache, type SearchResultKv } from './resultCache';
import {
  ALGOLIA_TIMEOUT_MS,
  algoliaQuotaBlocksSearch,
  requestIsAlgoliaPublicOnly,
  type AlgoliaQuotaState,
  type ProviderSearchInput,
  type ProviderSearchPage,
  type SearchProvider,
} from './types';

export interface AlgoliaEnv {
  ALGOLIA_ENABLED?: string;
  /** Defaults to the MCP-linked Free app when unset. */
  ALGOLIA_APP_ID?: string;
  /** Server-only. Never bind to Pages or expose to the client. */
  ALGOLIA_ADMIN_KEY?: string;
  ALGOLIA_SEARCH_KEY?: string;
}

export interface AlgoliaDeps {
  /** Injected clock/fetch for tests. */
  fetch?: typeof fetch;
  nowMs?: () => number;
  /** Monthly quota snapshot (KV/Redis). Missing → treat as unused (0). */
  readQuota?: () => Promise<AlgoliaQuotaState | null>;
  /** Called after a completed Algolia HTTP search (not on timeout/error). */
  onSearchCounted?: (by?: number) => Promise<void>;
  /** Optional real multi-index search; default uses algoliaMultiSearch. */
  multiSearch?: (input: ProviderSearchInput) => Promise<RankedResult[]>;
  /** Edge CACHE_KV for short-lived Algolia pages (public types only). */
  resultCacheKv?: SearchResultKv;
}

function monthKeyUtc(nowMs: number): string {
  const d = new Date(nowMs);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function algoliaConfigured(env: AlgoliaEnv): boolean {
  return env.ALGOLIA_ENABLED === 'on'
    && Boolean(env.ALGOLIA_APP_ID)
    && Boolean(env.ALGOLIA_SEARCH_KEY || env.ALGOLIA_ADMIN_KEY);
}

export function createAlgoliaSearchProvider(env: AlgoliaEnv, deps: AlgoliaDeps = {}): SearchProvider {
  const nowMs = deps.nowMs ?? (() => Date.now());

  return {
    id: 'algolia',
    available(input) {
      if (!algoliaConfigured(env)) return false;
      if (!requestIsAlgoliaPublicOnly(input.params.types)) return false;
      return true;
    },
    async search(input: ProviderSearchInput): Promise<ProviderSearchPage> {
      const started = nowMs();
      const cached = await readAlgoliaResultCache(deps.resultCacheKv, input);
      if (cached) {
        return {
          results: cached.results,
          nextCursor: cached.nextCursor,
          source: 'cache',
          fallbackReason: cached.results.length === 0 ? 'empty_algolia' : null,
          tookMs: nowMs() - started,
          rawHitCount: cached.results.length,
        };
      }

      const quota = deps.readQuota ? await deps.readQuota() : null;
      const state: AlgoliaQuotaState = quota ?? {
        monthKey: monthKeyUtc(started),
        searchesUsed: 0,
        recordsIndexed: 0,
      };
      if (algoliaQuotaBlocksSearch(state)) {
        return {
          results: [],
          nextCursor: null,
          source: 'algolia',
          fallbackReason: 'algolia_quota',
          tookMs: nowMs() - started,
        };
      }

      const run = deps.multiSearch ?? ((inp: ProviderSearchInput) => algoliaMultiSearch(env, inp, deps.fetch));

      try {
        const results = await Promise.race([
          run(input),
          new Promise<never>((_, reject) => {
            setTimeout(() => reject(new Error('algolia_timeout')), ALGOLIA_TIMEOUT_MS);
          }),
        ]);
        // Count only completed HTTP searches — timeouts/errors must not burn Free quota.
        if (deps.onSearchCounted) await deps.onSearchCounted(1);
        await writeAlgoliaResultCache(deps.resultCacheKv, input, {
          results,
          nextCursor: null,
        });
        return {
          results,
          nextCursor: null,
          source: 'algolia',
          fallbackReason: results.length === 0 ? 'empty_algolia' : null,
          tookMs: nowMs() - started,
          rawHitCount: results.length,
        };
      } catch (error) {
        const message = (error as Error)?.message ?? '';
        const reason = message.includes('timeout') ? 'algolia_timeout' : 'algolia_error';
        return {
          results: [],
          nextCursor: null,
          source: 'algolia',
          fallbackReason: reason,
          tookMs: nowMs() - started,
        };
      }
    },
  };
}

