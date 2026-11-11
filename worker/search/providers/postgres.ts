/**
 * Postgres FTS provider — wraps the existing lexical/hybrid executeSearch path.
 * Always available; this is the fallback and the private/RAG path.
 */

import {
  executeSearch,
  type SearchDeps,
  type SearchRequestParams,
} from '../api';
import type { PersonalizationContext } from '../ranking';
import type { RetrievalEnv } from '../retrieval';
import type { ProviderSearchInput, ProviderSearchPage, SearchProvider } from './types';

export function createPostgresSearchProvider(
  env: RetrievalEnv,
  deps: SearchDeps,
  personalization: PersonalizationContext | null = null,
): SearchProvider {
  return {
    id: 'supabase_fts',
    available() {
      return true;
    },
    async search(input: ProviderSearchInput): Promise<ProviderSearchPage> {
      const started = Date.now();
      const outcome = await executeSearch(input.params as SearchRequestParams, env, deps, personalization);
      const source = outcome.strategy === 'hybrid' && !outcome.degraded ? 'hybrid' : 'supabase_fts';
      return {
        results: outcome.results,
        nextCursor: outcome.nextCursor,
        source,
        fallbackReason: null,
        tookMs: Date.now() - started,
        rawHitCount: outcome.results.length,
      };
    },
  };
}
