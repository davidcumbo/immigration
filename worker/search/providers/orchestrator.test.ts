import { describe, expect, it } from 'vitest';
import { planQuery } from '../planner';
import { searchWithFallback } from './orchestrator';
import type { ProviderSearchInput, ProviderSearchPage, SearchProvider } from './types';
import type { RankedResult } from '../ranking';

const hit = (id: string): RankedResult => ({
  id,
  type: 'post',
  title: id,
  link: `/post/${id}`,
  score: 1,
  group: 'content',
  description: null,
  thumbnail: null,
  location: null,
  category: null,
  author: null,
  metrics: null,
  meta: null,
  createdAt: null,
  relevance: 1,
});

function input(types?: Array<'post' | 'profile' | 'event' | 'country' | 'job'>): ProviderSearchInput {
  const plan = planQuery('porto', { aiSearchAvailable: false, requestedTypes: types as never });
  return {
    plan,
    params: {
      q: 'porto',
      types: types as never,
      country: null,
      city: null,
      category: null,
      limit: 10,
      offset: 0,
    },
  };
}

function provider(
  id: SearchProvider['id'],
  available: boolean,
  page: ProviderSearchPage,
): SearchProvider {
  return {
    id,
    available: () => available,
    search: async () => page,
  };
}

describe('searchWithFallback', () => {
  it('uses Algolia when it returns hits for a public-only type filter', async () => {
    const outcome = await searchWithFallback(input(['post']), {
      algolia: provider('algolia', true, {
        results: [hit('a')],
        nextCursor: null,
        source: 'algolia',
        fallbackReason: null,
        tookMs: 12,
      }),
      postgres: provider('supabase_fts', true, {
        results: [hit('b')],
        nextCursor: null,
        source: 'supabase_fts',
        fallbackReason: null,
        tookMs: 40,
      }),
    });
    expect(outcome.source).toBe('algolia');
    expect(outcome.results.map((r) => r.id)).toEqual(['a']);
    expect(outcome.triedAlgolia).toBe(true);
    expect(outcome.postgresRoundTrip).toBe(false);
    expect(outcome.fallbackReason).toBeNull();
  });

  it('falls back to Postgres on Algolia timeout without failing the request', async () => {
    const outcome = await searchWithFallback(input(['post']), {
      algolia: provider('algolia', true, {
        results: [],
        nextCursor: null,
        source: 'algolia',
        fallbackReason: 'algolia_timeout',
        tookMs: 801,
      }),
      postgres: provider('supabase_fts', true, {
        results: [hit('pg')],
        nextCursor: null,
        source: 'supabase_fts',
        fallbackReason: null,
        tookMs: 30,
      }),
    });
    expect(outcome.source).toBe('supabase_fts');
    expect(outcome.fallbackReason).toBe('algolia_timeout');
    expect(outcome.results[0]?.id).toBe('pg');
    expect(outcome.triedAlgolia).toBe(true);
    expect(outcome.postgresRoundTrip).toBe(true);
  });

  it('skips Algolia for broad (all-types) search to protect Free quota', async () => {
    const outcome = await searchWithFallback(input(undefined), {
      algolia: provider('algolia', false, {
        results: [],
        nextCursor: null,
        source: 'algolia',
        fallbackReason: 'algolia_disabled',
        tookMs: 0,
      }),
      postgres: provider('supabase_fts', true, {
        results: [hit('all')],
        nextCursor: null,
        source: 'supabase_fts',
        fallbackReason: null,
        tookMs: 25,
      }),
    });
    expect(outcome.triedAlgolia).toBe(false);
    expect(outcome.fallbackReason).toBeNull();
    expect(outcome.source).toBe('supabase_fts');
  });

  it('records algolia_disabled (not private) when public types are requested but provider is off', async () => {
    const outcome = await searchWithFallback(input(['post']), {
      algolia: provider('algolia', false, {
        results: [],
        nextCursor: null,
        source: 'algolia',
        fallbackReason: 'algolia_disabled',
        tookMs: 0,
      }),
      postgres: provider('supabase_fts', true, {
        results: [hit('pg')],
        nextCursor: null,
        source: 'supabase_fts',
        fallbackReason: null,
        tookMs: 20,
      }),
    });
    expect(outcome.triedAlgolia).toBe(false);
    expect(outcome.fallbackReason).toBe('algolia_disabled');
    expect(outcome.source).toBe('supabase_fts');
  });

  it('falls back when Algolia returns empty', async () => {
    const outcome = await searchWithFallback(input(['event']), {
      algolia: provider('algolia', true, {
        results: [],
        nextCursor: null,
        source: 'algolia',
        fallbackReason: 'empty_algolia',
        tookMs: 20,
      }),
      postgres: provider('supabase_fts', true, {
        results: [hit('evt')],
        nextCursor: null,
        source: 'supabase_fts',
        fallbackReason: null,
        tookMs: 15,
      }),
    });
    expect(outcome.fallbackReason).toBe('empty_algolia');
    expect(outcome.results[0]?.id).toBe('evt');
  });
});
