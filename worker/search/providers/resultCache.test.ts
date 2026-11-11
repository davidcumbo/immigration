import { describe, expect, it } from 'vitest';
import {
  ALGOLIA_RESULT_CACHE_PREFIX,
  algoliaResultCacheKey,
  readAlgoliaResultCache,
  writeAlgoliaResultCache,
} from './resultCache';
import type { ProviderSearchInput } from './types';
import type { QueryPlan } from '../planner';

function fakeKv() {
  const store = new Map<string, string>();
  return {
    store,
    async get(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    async put(key: string, value: string) {
      store.set(key, value);
    },
  };
}

const plan = {
  normalizedQuery: 'lisboa',
  intent: 'entity_lookup',
  strategy: 'lexical',
  typeWeights: {},
  primaryTypes: ['post', 'profile'],
  locationHint: null,
  exactNameIntent: false,
} as QueryPlan;

function input(overrides: Partial<ProviderSearchInput['params']> = {}): ProviderSearchInput {
  return {
    params: {
      q: 'Lisboa',
      types: ['post', 'profile'],
      country: null,
      city: null,
      category: null,
      limit: 10,
      offset: 0,
      ...overrides,
    },
    plan,
  };
}

describe('Algolia result edge cache', () => {
  it('keys by normalized query + filters', () => {
    const a = algoliaResultCacheKey(input({ q: '  Lisboa ' }));
    const b = algoliaResultCacheKey(input({ q: 'lisboa' }));
    expect(a).toBe(b);
    expect(a.startsWith(ALGOLIA_RESULT_CACHE_PREFIX)).toBe(true);
  });

  it('round-trips results through KV', async () => {
    const kv = fakeKv();
    const page = {
      results: [{
        type: 'post' as const,
        id: '1',
        title: 'Hello',
        description: null,
        thumbnail: null,
        link: '/post/1',
        location: null,
        category: null,
        createdAt: null,
        relevance: 1,
        metrics: null,
        meta: null,
        author: null,
        score: 1,
        group: 'content' as const,
      }],
      nextCursor: null,
    };
    await writeAlgoliaResultCache(kv, input(), page);
    const hit = await readAlgoliaResultCache(kv, input());
    expect(hit?.results).toHaveLength(1);
    expect(hit?.results[0]?.title).toBe('Hello');
  });

  it('misses when KV is absent', async () => {
    await expect(readAlgoliaResultCache(undefined, input())).resolves.toBeNull();
  });
});
