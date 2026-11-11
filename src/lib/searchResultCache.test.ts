import { describe, expect, it, beforeEach } from 'vitest';
import { clearSearchCacheForTests, readSearchCache, searchCacheKey, writeSearchCache } from './searchResultCache';
import type { SearchResponse } from './searchClient';

const sample = (): SearchResponse => ({
  results: [],
  groups: [],
  intent: 'general',
  primaryTypes: [],
  nextCursor: null,
  degraded: false,
  source: 'supabase_fts',
});

describe('searchResultCache', () => {
  beforeEach(() => clearSearchCacheForTests());

  it('round-trips a page in memory', () => {
    const key = searchCacheKey({ q: 'Lisboa', limit: 10 });
    writeSearchCache(key, sample());
    expect(readSearchCache(key)?.source).toBe('supabase_fts');
  });

  it('keys by query and filters, not by token', () => {
    const a = searchCacheKey({ q: 'porto', country: 'PT', limit: 10 });
    const b = searchCacheKey({ q: 'porto', country: 'AO', limit: 10 });
    expect(a).not.toBe(b);
  });
});
