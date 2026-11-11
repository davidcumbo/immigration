import { describe, expect, it, vi } from 'vitest';
import { createAlgoliaSearchProvider } from './algolia';
import type { ProviderSearchInput } from './types';
import type { QueryPlan } from '../planner';

const plan = {
  normalizedQuery: 'porto',
  intent: 'general',
  strategy: 'lexical',
  typeWeights: {},
  primaryTypes: ['post'],
  locationHint: null,
  exactNameIntent: false,
} as QueryPlan;

function input(): ProviderSearchInput {
  return {
    params: {
      q: 'porto',
      types: ['post'],
      country: null,
      city: null,
      category: null,
      limit: 10,
      offset: 0,
    },
    plan,
  };
}

const envOn = {
  ALGOLIA_ENABLED: 'on',
  ALGOLIA_APP_ID: 'APP',
  ALGOLIA_SEARCH_KEY: 'KEY',
};

describe('createAlgoliaSearchProvider', () => {
  it('counts Free quota only after a successful HTTP search', async () => {
    const onSearchCounted = vi.fn(async () => undefined);
    const multiSearch = vi.fn(async () => [{
      type: 'post' as const,
      id: '1',
      title: 'Porto',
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
      score: 2,
      group: 'content' as const,
    }]);

    const provider = createAlgoliaSearchProvider(envOn, { onSearchCounted, multiSearch });
    const page = await provider.search(input());
    expect(page.source).toBe('algolia');
    expect(page.fallbackReason).toBeNull();
    expect(onSearchCounted).toHaveBeenCalledTimes(1);
  });

  it('does not count quota on timeout', async () => {
    const onSearchCounted = vi.fn(async () => undefined);
    const multiSearch = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 50));
      return [];
    });
    const provider = createAlgoliaSearchProvider(envOn, {
      onSearchCounted,
      multiSearch,
      // Force immediate timeout via race against 800ms — use a stub that rejects fast:
    });
    // Override by injecting a multiSearch that rejects as timeout.
    const timed = createAlgoliaSearchProvider(envOn, {
      onSearchCounted,
      multiSearch: async () => {
        throw new Error('algolia_timeout');
      },
    });
    const page = await timed.search(input());
    expect(page.fallbackReason).toBe('algolia_timeout');
    expect(onSearchCounted).not.toHaveBeenCalled();
  });

  it('serves edge-cache hits without counting quota', async () => {
    const onSearchCounted = vi.fn(async () => undefined);
    const multiSearch = vi.fn(async () => []);
    const store = new Map<string, string>();
    const kv = {
      async get(key: string) {
        return store.get(key) ?? null;
      },
      async put(key: string, value: string) {
        store.set(key, value);
      },
    };
    await kv.put(
      // key computed inside provider; seed via first write from a successful search
      'seed',
      'x',
    );

    const writer = createAlgoliaSearchProvider(envOn, {
      onSearchCounted,
      multiSearch: async () => [{
        type: 'post' as const,
        id: '9',
        title: 'Cached',
        description: null,
        thumbnail: null,
        link: '/post/9',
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
      resultCacheKv: kv,
    });
    await writer.search(input());
    expect(onSearchCounted).toHaveBeenCalledTimes(1);

    const reader = createAlgoliaSearchProvider(envOn, {
      onSearchCounted,
      multiSearch,
      resultCacheKv: kv,
    });
    const cached = await reader.search(input());
    expect(cached.source).toBe('cache');
    expect(cached.results[0]?.title).toBe('Cached');
    expect(multiSearch).not.toHaveBeenCalled();
    expect(onSearchCounted).toHaveBeenCalledTimes(1);
  });
});
